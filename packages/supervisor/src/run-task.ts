import { PRIORITIES, type Task, type TaskSummary } from '@ashlar/shared';
import { existsSync } from 'node:fs';
import { appendFile, readFile, rm } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import {
  type AgentCommand,
  type AgentOptions,
  agentEnv,
  buildPrompt,
  runAgent,
  supportsReadOnly,
} from './agents.ts';
import { type Api, isLost, isRejected } from './api.ts';
import type { Config } from './config.ts';
import { forbiddenReason } from './forbidden.ts';
import * as git from './git.ts';
import type { PullRequest } from './github.ts';
import { type Log, messageOf } from './log.ts';
import { type AgentOutput, formatAnswer, formatPlan, parseOutput } from './output.ts';
import type { Store, TaskState } from './state.ts';

export interface Deps {
  config: Config;
  api: Api;
  store: Store;
  log: Log;
  signal: AbortSignal;
  command: (prompt: string, options?: AgentOptions) => AgentCommand;
  openPullRequest: (repo: string, pr: PullRequest) => Promise<string>;
}

const MAX_PUBLISH_ATTEMPTS = 5;

/** Does one unit of work: resumes the pending task or takes a new one. False if there is none. */
export async function step(deps: Deps): Promise<boolean> {
  const pending = deps.store.load();
  if (!pending) return takeNext(deps);
  deps.log('info', 'task_resumed', { task: pending.task, phase: pending.phase });
  if (pending.phase === 'claiming') return claimAndRun(deps, pending);
  if (pending.phase === 'running') {
    await giveBack(deps, pending, 'El supervisor se reinició mientras el agente trabajaba.');
  } else if (pending.phase === 'publishing') {
    await publish(deps, pending);
  } else if (pending.phase === 'planned') {
    await publishPlan(deps, pending);
  } else {
    await giveBack(deps, pending, pending.reason ?? 'Motivo desconocido.');
  }
  return true;
}

const byPriority = (a: TaskSummary, b: TaskSummary) =>
  PRIORITIES.indexOf(b.priority) - PRIORITIES.indexOf(a.priority);

async function takeNext(deps: Deps): Promise<boolean> {
  const { api, config, store, log } = deps;
  const tasks = (await api.todo(config.agent)).sort(byPriority);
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
    const prompt = buildPrompt(task, await api.comments(state.task), state.branch);
    run = await launch(deps, state, prompt);
    failure = run.failure;
    if (!failure) {
      failure = forbiddenReason([
        ...(await git.pendingFiles(state.worktree)),
        ...(await git.committedFiles(state.repo, state.branch, state.base)),
      ]);
      // The answer could quote what those files contain.
      if (failure) run.answer = '';
    }
    if (!failure) {
      await git.commitPending(state.worktree, state.branch, `${state.task}: ${state.title}`);
      const worked = await git.hasNewWork(state.repo, state.branch, state.base);
      failure = worked ? null : 'El agente terminó sin hacer cambios.';
    }
  } catch (error) {
    failure = messageOf(error);
  }

  const report = answerOf(deps, run);
  if (failure) return giveBack(deps, { ...state, report }, withLog(failure, run));
  const ready: TaskState = { ...state, phase: 'publishing', report };
  deps.store.save(ready);
  await publish(deps, ready);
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
    failure = run.failure;
    if ((await git.snapshot(state.worktree)) !== before) {
      failure = 'El agente modificó el worktree mientras preparaba el plan.';
    }
    text = formatPlan(config.cli, run.answer, config.planLabel!);
    if (!text) failure ??= 'El agente terminó sin escribir un plan.';
  } catch (error) {
    failure = messageOf(error);
  }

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
  deps.log('info', 'plan_published', { task: state.task });
}

interface AgentRun {
  /** Why the run is not valid. Null if the agent finished normally. */
  failure: string | null;
  /** Empty if the output of the CLI is not being read. */
  answer: string;
  logFile: string;
}

const answerOf = ({ config }: Deps, run?: AgentRun) =>
  (config.report && run && formatAnswer(config.cli, run.answer)) || undefined;

const withLog = (failure: string, run?: AgentRun) =>
  run ? `${failure}\n\nSalida del agente: \`${run.logFile}\`` : failure;

/** Runs the agent in the worktree of the task and says how it went. */
async function launch(
  deps: Deps,
  state: TaskState,
  prompt: string,
  options: AgentOptions = {},
): Promise<AgentRun> {
  const { config, store, log } = deps;
  const time = new Date().toISOString().replace(/:/g, '');
  const logFile = join(store.logs, `${state.task}-${time}.log`);
  const outputFile = config.report || options.readOnly ? `${logFile}.out` : undefined;
  log('info', 'agent_started', { task: state.task, cli: config.cli, logFile, ...options });
  const result = await runAgent(deps.command(prompt, options), {
    cwd: state.worktree,
    env: agentEnv(process.env, join(store.dir, 'no-credentials')),
    logFile,
    outputFile,
    timeoutMs: config.timeoutMs,
    signal: deps.signal,
  });
  const output = outputFile ? await collectOutput(config.cli, outputFile, logFile) : null;
  log('info', 'agent_finished', {
    task: state.task,
    ...result,
    ...(output?.sessionId && { session: output.sessionId }),
  });
  let failure = output?.error ?? null;
  if (result.status === 'timeout') {
    failure = `El agente superó el tiempo máximo de ${config.timeoutMs / 60_000} minutos.`;
  } else if (result.status === 'aborted') {
    failure = 'El supervisor se detuvo mientras el agente trabajaba.';
  } else if (result.code !== 0) {
    failure = `El agente terminó con el código ${result.code ?? 'desconocido'}.`;
  }
  return { failure, answer: output?.answer ?? '', logFile };
}

/** Reads the standard output of the agent and moves it to its log, which is the file people read. */
async function collectOutput(
  cli: Config['cli'],
  outputFile: string,
  logFile: string,
): Promise<AgentOutput> {
  // Without the file, the supervisor stopped before starting the agent.
  const stdout = existsSync(outputFile) ? await readFile(outputFile, 'utf8') : '';
  await appendFile(logFile, stdout);
  await rm(outputFile, { force: true });
  return parseOutput(cli, stdout);
}

/** Publishes the answer of the agent, once. */
async function publishReport({ api, store, log }: Deps, state: TaskState): Promise<TaskState> {
  if (!state.report || state.reported) return state;
  try {
    await api.comment(state.task, state.report);
  } catch (error) {
    if (!isLost(error)) throw error;
    log('warn', 'task_lost', { task: state.task, reason: messageOf(error) });
  }
  const reported = { ...state, reported: true };
  store.save(reported);
  return reported;
}

/** Every step can be repeated, so an interrupted publication starts again from the top. */
async function publish(deps: Deps, ready: TaskState): Promise<void> {
  const { api, config, store, log } = deps;
  // Again, just before pushing: the task may have been waiting since before a restart.
  const files = await git.committedFiles(ready.repo, ready.branch, ready.base);
  const forbidden = forbiddenReason(files);
  if (forbidden) return giveBack(deps, { ...ready, report: undefined }, forbidden);
  const state = await publishReport(deps, ready);
  let prUrl: string;
  try {
    await git.pushBranch(state.repo, state.branch);
    prUrl = await deps.openPullRequest(state.repo, {
      branch: state.branch,
      base: state.base,
      title: `${state.task}: ${state.title}`,
      body: `Tarea ${state.task}. Abierto por ashlar-supervisor con el agente ${config.agent}.`,
    });
  } catch (error) {
    const attempts = state.attempts + 1;
    if (attempts >= MAX_PUBLISH_ATTEMPTS) {
      const reason = `No se pudo publicar la rama \`${state.branch}\`: ${messageOf(error)}`;
      return giveBack(deps, state, reason);
    }
    store.save({ ...state, attempts });
    throw error;
  }
  try {
    const task = await api.setBranch(state.task, { branch: state.branch, prUrl });
    // If a person moved or reassigned the task in the meantime, their decision stands.
    if (task.status.category === 'in_progress' && task.assignee?.slug === config.agent) {
      if (!(await api.moveToReview(task))) {
        const why = 'La tarea sigue en curso porque el tablero no tiene un estado de revisión.';
        await api.comment(
          state.task,
          `He terminado y el PR está listo para revisar: ${prUrl}\n\n${why}`,
        );
      }
    }
  } catch (error) {
    if (!isLost(error)) throw error;
    log('warn', 'task_lost', { task: state.task, reason: messageOf(error) });
  }
  store.clear();
  log('info', 'task_published', { task: state.task, prUrl });
}

/** Explains the failure and gives the task back. */
async function giveBack(deps: Deps, state: TaskState, reason: string): Promise<void> {
  const returning: TaskState = { ...state, phase: 'returning', reason };
  deps.store.save(returning);
  deps.log('error', 'task_failed', { task: state.task, reason });
  const kept = `El trabajo sin publicar, si lo hay, sigue en \`${state.worktree}\`.`;
  const parts = [`No he podido terminar la tarea. ${reason}`, kept];
  if (state.report && !state.reported) parts.push(state.report);
  await handBack(deps, returning, parts.join('\n\n'));
}

/**
 * Comments and blocks the task until a person moves it. Without a blocked status it is released
 * instead: it goes back to "to do" unassigned, so it is not retried either.
 */
async function handBack(deps: Deps, state: TaskState, comment: string): Promise<void> {
  const { api, config, store, log } = deps;
  try {
    const task = await api.task(state.task);
    if (task.assignee?.slug === config.agent) {
      if (!state.commented) {
        await api.comment(state.task, comment);
        store.save({ ...state, commented: true });
      }
      // If a person already moved it, their decision stands.
      if (task.status.category === 'in_progress' && !(await api.block(task))) {
        await api.release(state.task);
      }
    }
  } catch (error) {
    if (!isLost(error)) throw error;
    log('warn', 'task_lost', { task: state.task, reason: messageOf(error) });
  }
  store.clear();
}
