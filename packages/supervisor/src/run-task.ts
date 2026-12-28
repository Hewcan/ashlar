import { PRIORITIES, type Task, type TaskSummary } from '@ashlar/shared';
import { isAbsolute, join } from 'node:path';
import { buildPrompt, supportsReadOnly, TAKE_OVER_PROMPT_BYTES } from './agents.ts';
import { isRejected } from './api.ts';
import type { Deps } from './deps.ts';
import {
  finishPostponing,
  giveBack,
  handBack,
  handleFailure,
  postpone,
  publish,
  publishReport,
} from './finish.ts';
import * as git from './git.ts';
import { type AgentRun, answerOf, commitWork, launch, withFallback, withLog } from './launch.ts';
import { messageOf } from './log.ts';
import { formatPlan } from './output.ts';
import { deliver, fix, review } from './review-task.ts';
import { EVERY_TASK, type TaskState } from './state.ts';

/** Does one unit of work: resumes the pending task or takes a new one. False if there is none. */
export async function step(deps: Deps): Promise<boolean> {
  const pending = deps.store.load();
  try {
    return await advance(deps, pending);
  } catch (error) {
    const state = deps.store.load();
    if (!state) throw error;
    await handleFailure(deps, state, error);
    return true;
  }
}

async function advance(deps: Deps, pending: TaskState | null): Promise<boolean> {
  if (!pending) return takeNext(deps);
  if (pending.phase === 'reviewing' && isWaiting(deps, EVERY_TASK)) {
    await publishReport(deps, pending); // In case it could not be published before.
    return false;
  }
  deps.log('info', 'task_resumed', { task: pending.task, phase: pending.phase });
  if (pending.phase === 'claiming') return claimAndRun(deps, pending);
  if (pending.phase === 'running') {
    await giveBack(deps, pending, 'El supervisor se reinició mientras el agente trabajaba.');
  } else if (pending.phase === 'publishing') {
    await publish(deps, pending);
  } else if (pending.phase === 'reviewing') {
    await review(deps, pending);
  } else if (pending.phase === 'fixing') {
    await fix(deps, pending);
  } else if (pending.phase === 'postponing') {
    await finishPostponing(deps, pending);
  } else if (pending.phase === 'planned') {
    await publishPlan(deps, pending);
  } else {
    await giveBack(deps, pending, pending.reason ?? 'Motivo desconocido.');
  }
  return true;
}

const isWaiting = ({ store }: Deps, key: string) => (store.waits[key]?.until ?? 0) > Date.now();

const byPriority = (a: TaskSummary, b: TaskSummary) =>
  PRIORITIES.indexOf(b.priority) - PRIORITIES.indexOf(a.priority);

async function takeNext(deps: Deps): Promise<boolean> {
  const { api, config, store, log } = deps;
  if (isWaiting(deps, EVERY_TASK)) return false;
  const tasks = (await api.todo(config.agent))
    .filter(({ key }) => !isWaiting(deps, key))
    .sort(byPriority);
  if (tasks.length === 0) return false;
  const boards = new Map((await api.boards()).map((board) => [board.key, board]));

  for (const task of tasks) {
    if (deps.signal.aborted) return false;
    const board = boards.get(task.board);
    const repo = board?.repoPath;
    if (!board || !repo || !isAbsolute(repo) || !(await git.isRepo(repo))) {
      log('warn', 'task_skipped', { task: task.key, reason: 'no_repository', repo });
      continue;
    }
    // Before claiming: an unreachable remote must not cost the task its assignee.
    try {
      await git.fetchOrigin(repo);
    } catch (error) {
      log('warn', 'task_skipped', { task: task.key, reason: messageOf(error) });
      continue;
    }
    const state: TaskState = {
      phase: 'claiming',
      task: task.key,
      title: task.title,
      branch: ownBranch(task) ?? git.branchFor(task.key, task.title),
      base: board.defaultBranch,
      repo,
      worktree: join(store.worktrees, task.key),
      attempts: 0,
    };
    store.save(state);
    if (await claimAndRun(deps, state)) return true;
  }
  return false;
}

/** Branch of an earlier round. The title may have changed since then. */
function ownBranch({ key, branch }: TaskSummary): string | null {
  if (!branch || !git.AGENT_BRANCH.test(branch)) return null;
  return branch === `agent/${key}` || branch.startsWith(`agent/${key}-`) ? branch : null;
}

/** False if the task could not be claimed. Repeating a claim is harmless. */
async function claimAndRun(deps: Deps, state: TaskState): Promise<boolean> {
  const { api, config, store, log } = deps;
  let task;
  try {
    task = await api.claim(state.task);
  } catch (error) {
    if (!isRejected(error)) throw error;
    store.clear();
    log('info', 'claim_rejected', { task: state.task, reason: messageOf(error) });
    return false;
  }
  store.save({ ...state, phase: 'running' });
  log('info', 'task_claimed', { task: state.task, branch: state.branch });

  const isPlan = ({ name }: { name: string }) =>
    name.toLowerCase() === config.planLabel?.toLowerCase();
  if (task.labels.some(isPlan)) await plan(deps, state, task);
  else await implement(deps, state, task);
  return true;
}

async function implement(deps: Deps, state: TaskState, task: Task): Promise<void> {
  const { api } = deps;
  let failure: string | null;
  let run: AgentRun | undefined;
  try {
    await git.prepareWorktree(state.repo, state.worktree, state.branch, state.base);
    await api.setBranch(state.task, { branch: state.branch });
    const comments = await api.comments(state.task);
    run = await launch(deps, state, buildPrompt(task, comments, state.branch));
    run = await withFallback(deps, state, run, async () =>
      buildPrompt(task, comments, state.branch, { maxBytes: TAKE_OVER_PROMPT_BYTES }),
    );
    failure = run.failure;
    if (!failure) {
      failure = await commitWork(state);
      // The answer could quote what the forbidden files contain.
      if (failure) run.answer = '';
    }
    if (!failure) {
      const worked =
        (await git.hasNewWork(state.repo, state.branch, state.base)) ||
        (await lacksPullRequest(deps, state));
      failure = worked ? null : 'El agente terminó sin hacer cambios.';
    }
  } catch (error) {
    failure = messageOf(error);
  }

  if (run?.postpone) return postpone(deps, state, run);
  if (failure) {
    return giveBack(deps, { ...state, report: answerOf(deps, run) }, withLog(failure, run));
  }
  await deliver(deps, state, run!);
}

/** An earlier attempt pushed the branch but could not open its pull request. */
async function lacksPullRequest(deps: Deps, { repo, branch, base }: TaskState): Promise<boolean> {
  const tip = await git.uploadedTip(repo, branch, base);
  return tip !== null && !(await deps.hasPullRequest(repo, branch, tip));
}

/** Only reads the code: nothing is committed or pushed, and the task gets no branch. */
async function plan(deps: Deps, state: TaskState, task: Task): Promise<void> {
  const { api, config, store } = deps;
  if (!supportsReadOnly(config.cli)) {
    const reason = `La CLI ${config.cli} no permite trabajar en solo lectura, así que no puede hacer planes.`;
    return giveBack(deps, state, reason);
  }
  let failure: string | null;
  let run: AgentRun | undefined;
  let text: string | null = null;
  try {
    await git.prepareWorktree(state.repo, state.worktree, state.branch, state.base);
    const comments = await api.comments(state.task);
    const prompt = buildPrompt(task, comments, state.branch, { planning: true });
    const before = await git.snapshot(state.worktree);
    run = await launch(deps, state, prompt, { readOnly: true });
    const again = { planning: true, maxBytes: TAKE_OVER_PROMPT_BYTES };
    run = await withFallback(
      deps,
      state,
      run,
      async () => buildPrompt(task, comments, state.branch, again),
      { readOnly: true },
    );
    failure = run.failure;
    if ((await git.snapshot(state.worktree)) !== before) {
      failure = 'El agente modificó el worktree mientras preparaba el plan.';
      run.postpone = false;
    }
    text = formatPlan(run.cli, run.answer, config.planLabel!);
    if (!text) failure ??= 'El agente terminó sin escribir un plan.';
  } catch (error) {
    failure = messageOf(error);
  }

  if (run?.postpone) return postpone(deps, state, run);
  if (failure) {
    return giveBack(deps, { ...state, report: answerOf(deps, run) }, withLog(failure, run));
  }
  const ready: TaskState = { ...state, phase: 'planned', report: text! };
  store.save(ready);
  await publishPlan(deps, ready);
}

async function publishPlan(deps: Deps, state: TaskState): Promise<void> {
  // Without work of its own, the branch would only get old while the plan is discussed.
  try {
    if (!(await git.hasNewWork(state.repo, state.branch, state.base))) {
      await git.deleteLocal(state.repo, state.branch, deps.store.worktrees);
    }
  } catch (error) {
    deps.log('info', 'worktree_kept', { task: state.task, reason: messageOf(error) });
  }
  await handBack(deps, state, state.report!);
  deps.store.clearWaits(state.task, EVERY_TASK);
  deps.log('info', 'plan_published', { task: state.task });
}
