import { ApiError } from '@ashlar/mcp';
import { isLost, isOutage, isRejected } from './api.ts';
import type { Deps } from './deps.ts';
import { OutputTooLargeError } from './exec.ts';
import { forbiddenReason } from './forbidden.ts';
import * as git from './git.ts';
import type { AgentRun } from './launch.ts';
import { messageOf } from './log.ts';
import { noQuota } from './output.ts';
import { EVERY_TASK, type TaskState, type Wait } from './state.ts';

const MAX_ATTEMPTS = 5;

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
      warning: state.unreviewed ? state.reviewNote : undefined,
    });
  } catch (error) {
    throw new Error(`No se pudo publicar la rama \`${state.branch}\`: ${messageOf(error)}`);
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
  store.clearWaits(state.task, EVERY_TASK);
  log('info', 'task_published', { task: state.task, prUrl });
}

/** A version conflict is solved by reading the task again. */
const isFinal = (error: unknown) =>
  error instanceof OutputTooLargeError ||
  (isRejected(error) && !(error instanceof ApiError && error.code === 'version_conflict'));

/**
 * The pending task could not go on. Throws the error if it must be tried again; otherwise blocks
 * the task, so that it does not hold up the others.
 */
export async function handleFailure(deps: Deps, state: TaskState, error: unknown): Promise<void> {
  const { api, config, store, log } = deps;
  // An internal error can also be an outage, such as the database: then nothing else works.
  const works = () =>
    api.whoami().then(
      () => true,
      () => false,
    );
  if (isOutage(error) || !(await works())) throw error;

  const failedIn = `${state.phase}-${state.round ?? 0}`;
  const attempts = (state.failedIn === failedIn ? state.attempts : 0) + 1;
  if (!isFinal(error) && attempts < MAX_ATTEMPTS) {
    store.save({ ...state, attempts, failedIn });
    throw error;
  }
  if (state.phase !== 'returning') {
    const failed: TaskState = {
      ...state,
      commented: false,
      // The comment of this phase is the plan itself.
      reported: state.reported || (state.phase === 'planned' && state.commented),
      unclaimed: state.phase === 'claiming',
      // The report may be what the server rejects.
      report: isRejected(error) ? undefined : state.report,
    };
    return giveBack(deps, failed, messageOf(error));
  }
  // It cannot even be blocked.
  log('error', 'task_abandoned', { task: state.task, reason: messageOf(error) });
  if (state.unclaimed) {
    // Without a wait it would be taken again at once.
    const until = Date.now() + config.quotaWaitMs;
    store.waits = { ...store.waits, [state.task]: { until, failures: 0 } };
  }
  store.clear();
}

/** Explains the failure and gives the task back. */
export async function giveBack(deps: Deps, state: TaskState, reason: string): Promise<void> {
  const returning: TaskState = { ...state, phase: 'returning', reason };
  deps.store.save(returning);
  deps.log('error', 'task_failed', { task: state.task, reason });
  deps.store.clearWaits(state.task, EVERY_TASK);
  const kept = `El trabajo sin publicar, si lo hay, sigue en \`${state.worktree}\`.`;
  const parts = [`No he podido terminar la tarea. ${reason}`, kept];
  if (state.report && !state.reported) parts.push(state.report);
  await handBack(deps, returning, parts.join('\n\n'));
}

const MAX_WAIT_MS = 24 * 3_600_000;

/** Waits before the next attempt, twice as long after each failure in a row. */
export function extendWait({ config, store }: Deps, key: string): Wait {
  const { waits } = store;
  const failures = (waits[key]?.failures ?? 0) + 1;
  const time = Math.min(config.quotaWaitMs * 2 ** (failures - 1), MAX_WAIT_MS);
  const wait = { until: Date.now() + time, failures };
  store.waits = { ...waits, [key]: wait };
  return wait;
}

/** Nobody can go on for now: the task returns to "to do", still assigned, and waits. */
export async function postpone(
  deps: Deps,
  state: TaskState,
  { failure, quota, auth, cli }: AgentRun,
): Promise<void> {
  const { config, store, log } = deps;
  const { until: own, failures } = extendWait(deps, state.task);
  // The other tasks may still work if Antigravity failed for another reason.
  const until = quota || auth ? Math.max(own, extendWait(deps, EVERY_TASK).until) : own;
  const reason =
    cli === config.cli
      ? failure!
      : `${noQuota(config.cli)} Antigravity no ha podido continuar: ${failure}`;
  log('warn', 'task_postponed', { task: state.task, reason, until: new Date(until).toISOString() });
  // One comment is enough, however many times it is tried.
  const postponing: TaskState = {
    ...state,
    phase: 'postponing',
    reason,
    commented: failures > 1,
  };
  store.save(postponing);
  await finishPostponing(deps, postponing);
}

export async function finishPostponing(deps: Deps, state: TaskState): Promise<void> {
  const comment =
    `Tarea aplazada. ${state.reason}\n\nVuelve a «Por hacer» y la reintentaré más tarde: no hace ` +
    `falta que la muevas. El trabajo sigue en \`${state.worktree}\`.`;
  await handBack(deps, state, comment, 'postpone');
}

/**
 * Comments and blocks the task until a person moves it. Without a blocked status it is released
 * instead: it goes back to "to do" unassigned, so it is not retried either.
 */
export async function handBack(
  deps: Deps,
  state: TaskState,
  comment: string,
  target: 'block' | 'postpone' = 'block',
): Promise<void> {
  const { api, config, store, log } = deps;
  try {
    const task = await api.task(state.task);
    if (task.assignee?.slug === config.agent) {
      if (!state.commented) {
        try {
          await api.comment(state.task, comment);
          store.save({ ...state, commented: true });
        } catch (error) {
          // Blocking the task matters more than the comment. The reason is also in the log.
          if (state.phase !== 'returning' || isLost(error) || !isRejected(error)) throw error;
          log('warn', 'comment_rejected', { task: state.task, reason: messageOf(error) });
        }
      }
      // If a person already moved it, their decision stands.
      const { category } = task.status;
      const untouched = category === 'in_progress' || (state.unclaimed && category === 'todo');
      if (untouched && !(await api[target](task))) await api.release(state.task);
    }
  } catch (error) {
    if (!isLost(error)) throw error;
    log('warn', 'task_lost', { task: state.task, reason: messageOf(error) });
  }
  store.clear();
}
