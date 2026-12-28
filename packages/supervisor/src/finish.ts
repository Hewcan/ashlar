import { isLost } from './api.ts';
import type { Deps } from './deps.ts';
import { forbiddenReason } from './forbidden.ts';
import * as git from './git.ts';
import { messageOf } from './log.ts';
import type { TaskState } from './state.ts';

const MAX_PUBLISH_ATTEMPTS = 5;

/** Publishes the answer of the agent, once. */
export async function publishReport(
  { api, store, log }: Deps,
  state: TaskState,
): Promise<TaskState> {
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
export async function publish(deps: Deps, ready: TaskState): Promise<void> {
  const { api, config, store, log } = deps;
  // Again, just before pushing: the task may have been waiting since before a restart.
  const files = await git.committedFiles(ready.repo, ready.branch, ready.base);
  const forbidden = forbiddenReason(files);
  if (forbidden) return giveBack(deps, { ...ready, report: undefined }, forbidden);
  const tip = await git.localTip(ready.repo, ready.branch);
  if (ready.approvedTip && ready.approvedTip !== tip) {
    return giveBack(deps, ready, 'La rama cambió después de aprobarse la revisión.');
  }
  const state = await publishReport(deps, ready);
  let prUrl: string;
  try {
    await git.pushBranch(state.repo, state.branch);
    prUrl = await deps.openPullRequest(state.repo, {
      branch: state.branch,
      base: state.base,
      title: `${state.task}: ${state.title}`,
      body: [
        `Tarea ${state.task}. Abierto por ashlar-supervisor con el agente ${config.agent}.`,
        ...(state.reviewNote ? [state.reviewNote] : []),
      ].join('\n\n'),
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
export async function giveBack(deps: Deps, state: TaskState, reason: string): Promise<void> {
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
export async function handBack(deps: Deps, state: TaskState, comment: string): Promise<void> {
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
