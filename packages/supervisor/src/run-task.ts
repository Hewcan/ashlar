import { PRIORITIES, type TaskSummary } from '@ashlar/shared';
import { isAbsolute, join } from 'node:path';
import { type AgentCommand, agentEnv, buildPrompt, runAgent } from './agents.ts';
import { type Api, isLost, isRejected } from './api.ts';
import type { Config } from './config.ts';
import * as git from './git.ts';
import type { PullRequest } from './github.ts';
import { type Log, messageOf } from './log.ts';
import type { Store, TaskState } from './state.ts';

export interface Deps {
  config: Config;
  api: Api;
  store: Store;
  log: Log;
  signal: AbortSignal;
  command: (prompt: string) => AgentCommand;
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

  const logFile = join(
    store.logs,
    `${state.task}-${new Date().toISOString().replace(/:/g, '')}.log`,
  );
  let failure: string | null;
  try {
    await git.prepareWorktree(state.repo, state.worktree, state.branch, state.base);
    await api.setBranch(state.task, { branch: state.branch });
    const prompt = buildPrompt(task, await api.comments(state.task), state.branch);
    log('info', 'agent_started', { task: state.task, cli: config.cli, logFile });
    const result = await runAgent(deps.command(prompt), {
      cwd: state.worktree,
      env: agentEnv(process.env, join(store.dir, 'no-credentials')),
      logFile,
      timeoutMs: config.timeoutMs,
      signal: deps.signal,
    });
    log('info', 'agent_finished', { task: state.task, ...result });
    if (result.status === 'timeout') {
      failure = `El agente superó el tiempo máximo de ${config.timeoutMs / 60_000} minutos.`;
    } else if (result.status === 'aborted') {
      failure = 'El supervisor se detuvo mientras el agente trabajaba.';
    } else if (result.code !== 0) {
      failure = `El agente terminó con el código ${result.code ?? 'desconocido'}.`;
    } else {
      await git.commitPending(state.worktree, state.branch, `${state.task}: ${state.title}`);
      const worked = await git.hasNewWork(state.repo, state.branch, state.base);
      failure = worked ? null : 'El agente terminó sin hacer cambios.';
    }
  } catch (error) {
    failure = messageOf(error);
  }

  if (failure) {
    await giveBack(deps, state, `${failure}\n\nSalida del agente: \`${logFile}\``);
  } else {
    const ready: TaskState = { ...state, phase: 'publishing' };
    store.save(ready);
    await publish(deps, ready);
  }
  return true;
}

/** Every step can be repeated, so an interrupted publication starts again from the top. */
async function publish(deps: Deps, state: TaskState): Promise<void> {
  const { api, config, store, log } = deps;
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

/**
 * Explains the failure and blocks the task until a person moves it. Without a blocked status
 * it is released instead: it goes back to "to do" unassigned, so it is not retried either.
 */
async function giveBack(deps: Deps, state: TaskState, reason: string): Promise<void> {
  const { api, config, store, log } = deps;
  const returning: TaskState = { ...state, phase: 'returning', reason };
  store.save(returning);
  log('error', 'task_failed', { task: state.task, reason });
  try {
    const task = await api.task(state.task);
    if (task.assignee?.slug === config.agent) {
      if (!returning.commented) {
        const kept = `El trabajo sin publicar, si lo hay, sigue en \`${state.worktree}\`.`;
        await api.comment(state.task, `No he podido terminar la tarea. ${reason}\n\n${kept}`);
        store.save({ ...returning, commented: true });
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
