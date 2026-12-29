import type { Task } from '@ashlar/shared';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { buildFixPrompt, buildPrompt, TAKE_OVER_PROMPT_BYTES } from './agents.ts';
import { isLost } from './api.ts';
import type { Deps } from './deps.ts';
import { extendWait, giveBack, postpone, publish, publishReport } from './finish.ts';
import * as git from './git.ts';
import {
  type AgentRun,
  answerOf,
  commitWork,
  execute,
  launch,
  withFallback,
  withLog,
} from './launch.ts';
import { messageOf } from './log.ts';
import { isAuthMessage, isQuotaMessage, noQuota, noSession } from './output.ts';
import {
  buildClosing,
  formatVerdict,
  isApproved,
  mergeVerdicts,
  parseReview,
  splitReview,
  type Verdict,
} from './review.ts';
import { EVERY_TASK, type TaskState } from './state.ts';

const MAX_REVIEW_ATTEMPTS = 2;

export const NOT_INDEPENDENT =
  '⚠️ **Sin revisión independiente:** el trabajo es de Antigravity, que también es el revisor.';

const TAKEN_OVER = 'Claude Code se quedó sin cuota y Antigravity terminó el trabajo.';
const PARTLY_INDEPENDENT =
  '⚠️ **Revisión no del todo independiente:** Antigravity, el revisor, hizo parte del trabajo.';

/** The work is committed: it goes to the review or, without one, to the pull request. */
export async function deliver(deps: Deps, state: TaskState, run: AgentRun): Promise<void> {
  const { config, store } = deps;
  // The agent works again: a later failure, also of the reviewer, is the first one in a row.
  store.clearWaits(state.task, EVERY_TASK);
  const report = answerOf(deps, run);
  if (config.review && run.cli !== 'antigravity') {
    const next: TaskState = {
      ...state,
      phase: 'reviewing',
      report,
      reported: false,
      sessionId: run.sessionId ?? state.sessionId,
      answer: run.answer.slice(0, 5_000),
      reviewFailures: 0,
    };
    store.save(next);
    return review(deps, next);
  }
  let note: string | undefined;
  if (run.cli !== config.cli) note = `${TAKEN_OVER}\n\n${NOT_INDEPENDENT}`;
  else if (config.review) note = NOT_INDEPENDENT;
  const next: TaskState = {
    ...state,
    phase: 'publishing',
    report: [note, report].filter(Boolean).join('\n\n') || undefined,
    reported: false,
    reviewNote: note,
  };
  store.save(next);
  await publish(deps, next);
}

/**
 * Asks for a verdict on the committed work. Only an approval leads to the pull request, except for
 * a change too big to be reviewed, which is published with a warning.
 */
export async function review(deps: Deps, pending: TaskState): Promise<void> {
  const { config, store, log } = deps;
  const state = await publishReport(deps, pending);
  const task = await stillOurs(deps, state);
  if (!task) return;

  const tip = await git.localTip(state.repo, state.branch);
  const outcome = await askReviewer(deps, state, task);
  if (outcome === 'aborted') return; // The state is saved: it goes on after the restart.
  if ('unavailable' in outcome) return pauseReview(deps, state, outcome.unavailable);
  if ('unreviewed' in outcome) {
    const { unreviewed: reason } = outcome;
    log('warn', 'review_skipped', { task: state.task, reason });
    const note =
      `⚠️ **Sin revisar:** el cambio es demasiado grande para Antigravity: ${reason}. ` +
      'Revísalo entero antes de fusionarlo.';
    const ready: TaskState = {
      ...state,
      phase: 'publishing',
      report: note,
      reported: false,
      reviewNote: note,
      unreviewed: true,
    };
    store.save(ready);
    return publish(deps, ready);
  }
  if ('failure' in outcome) {
    const reviewFailures = (state.reviewFailures ?? 0) + 1;
    log('warn', 'review_failed', { task: state.task, reason: outcome.failure, reviewFailures });
    if (reviewFailures >= MAX_REVIEW_ATTEMPTS) {
      const reason = `La revisión no se pudo completar: ${outcome.failure}. No cuenta como aprobada.`;
      return giveBack(deps, state, withLog(reason, outcome));
    }
    const again = { ...state, reviewFailures };
    store.save(again);
    return review(deps, again);
  }

  store.clearWaits(EVERY_TASK);
  const round = state.round ?? 0;
  const { verdict } = outcome;
  const text = formatVerdict(verdict, round + 1);
  const approved = isApproved(verdict);
  log('info', 'review_finished', { task: state.task, approved, round });
  const reviewed: TaskState = { ...state, report: text, reported: false, reviewFailures: 0 };
  if (approved) {
    const helped = await git.wasHelped(state.repo, state.branch);
    const ready: TaskState = {
      ...reviewed,
      report: helped ? `${text}\n\n${PARTLY_INDEPENDENT}` : text,
      phase: 'publishing',
      approvedTip: tip ?? undefined,
      reviewNote:
        `Aprobado por Antigravity en la revisión ${round + 1}.` +
        (helped ? `\n\n${PARTLY_INDEPENDENT}` : ''),
    };
    store.save(ready);
    return publish(deps, ready);
  }
  if (round >= config.reviewRounds) {
    const reason = `La revisión sigue pidiendo cambios tras ${round} rondas de corrección. Puntos pendientes, abajo.`;
    return giveBack(deps, reviewed, reason);
  }
  const next: TaskState = { ...reviewed, phase: 'fixing', requests: text };
  store.save(next);
  await fix(deps, next);
}

/** The committed work is kept, and the whole queue waits: every task needs the reviewer. */
async function pauseReview(deps: Deps, state: TaskState, reason: string): Promise<void> {
  const { until } = extendWait(deps, EVERY_TASK);
  const { task } = state;
  deps.log('warn', 'review_postponed', { task, reason, until: new Date(until).toISOString() });
  const report = `Revisión aplazada. ${reason}\n\nEl trabajo está hecho y se revisará más tarde.`;
  // One comment is enough, however many times it is tried.
  if (state.report === report) return;
  const next: TaskState = { ...state, report, reported: false };
  deps.store.save(next);
  await publishReport(deps, next);
}

type Outcome =
  | 'aborted'
  /** The reviewer has no quota or no session. */
  | { unavailable: string }
  | { verdict: Verdict }
  /** The reviewer cannot see the whole change, and trying again would not help. */
  | { unreviewed: string }
  | { failure: string; logFile?: string };

/** Several messages if the change does not fit in one. If any of them fails, none counts. */
async function askReviewer(deps: Deps, state: TaskState, task: Task): Promise<Outcome> {
  const { api, config } = deps;
  const { repo, branch, base, answer, requests } = state;
  const input = {
    task,
    comments: await api.comments(state.task),
    diff: await git.branchDiff(repo, branch, base),
    files: await git.branchContents(repo, branch, base),
    answer,
    requests,
  };
  const split = splitReview(input, config.reviewMaxParts);
  if ('reason' in split) return { unreviewed: split.reason };
  const verdicts: Verdict[] = [];
  for (const message of split.messages) {
    const outcome = await ask(deps, state, message);
    if (outcome === 'aborted' || !('verdict' in outcome)) return outcome;
    verdicts.push(outcome.verdict);
  }
  if (verdicts.length === 1) return { verdict: verdicts[0]! };
  const closing = await ask(deps, state, buildClosing(input, verdicts));
  if (closing === 'aborted' || !('verdict' in closing)) return closing;
  return { verdict: mergeVerdicts(verdicts, closing.verdict) };
}

async function ask(deps: Deps, state: TaskState, message: string): Promise<Outcome> {
  const { config, store } = deps;
  // An empty folder: the worktree could contain rules for the reviewer.
  const cwd = join(store.dir, 'review');
  await mkdir(cwd, { recursive: true });
  const { reviewTimeoutMs: timeoutMs } = config;
  const run = await execute(deps, state, deps.reviewCommand(message), {
    name: 'review',
    cwd,
    capture: true,
    timeoutMs,
  }).catch((error: unknown) => messageOf(error));
  if (typeof run === 'string') return { failure: run };
  const { result, stdout, stderr, logFile } = run;
  if (result.status === 'aborted') return 'aborted';
  if (result.status === 'timeout') {
    return { failure: `superó el tiempo máximo de ${timeoutMs / 60_000} minutos`, logFile };
  }
  try {
    const verdict = parseReview(stdout ?? '');
    if (result.code !== 0) throw new Error(`terminó con el código ${result.code}`);
    return { verdict };
  } catch (error) {
    const failure = messageOf(error);
    // Only what the CLI says: the events of the model are JSON, and can talk about quotas too.
    const plain = (stdout ?? '').split('\n').filter((line) => !line.startsWith('{'));
    const message = [...plain, stderr, failure].join('\n').slice(-4_000);
    if (isQuotaMessage('antigravity', message)) return { unavailable: noQuota('antigravity') };
    if (isAuthMessage('antigravity', message)) return { unavailable: noSession('antigravity') };
    return { failure, logFile };
  }
}

/** The agent corrects what the review asked for, in its own session if it can be continued. */
export async function fix(deps: Deps, pending: TaskState): Promise<void> {
  const state = await publishReport(deps, pending);
  const task = await stillOurs(deps, state);
  if (!task) return;

  const requests = state.requests!;
  let failure: string | null;
  let run: AgentRun | undefined;
  try {
    const { sessionId } = state;
    if (sessionId) run = await launch(deps, state, buildFixPrompt(requests), { sessionId });
    // The session may no longer exist. The worktree does.
    if (!run || (run.failure && run.status === 'exited' && !run.postpone)) {
      if (run) deps.log('warn', 'session_not_resumed', { task: state.task, reason: run.failure });
      const whole = buildPrompt(task, await deps.api.comments(state.task), state.branch);
      run = await launch(deps, state, buildFixPrompt(requests, whole));
    }
    run = await withFallback(deps, state, run, async () => {
      const comments = await deps.api.comments(state.task);
      const options = { maxBytes: TAKE_OVER_PROMPT_BYTES };
      return buildFixPrompt(requests, buildPrompt(task, comments, state.branch, options));
    });
    if (run.status === 'aborted') return; // The state is saved: it goes on after the restart.
    failure = run.failure;
    if (!failure) {
      failure = await commitWork(state);
      if (failure) run.answer = '';
    }
  } catch (error) {
    failure = messageOf(error);
  }
  if (run?.postpone) return postpone(deps, state, run);
  if (failure) {
    const report = answerOf(deps, run);
    return giveBack(deps, { ...state, report, reported: false }, withLog(failure, run));
  }
  await deliver(deps, { ...state, round: (state.round ?? 0) + 1 }, run!);
}

/** Null, and the task is forgotten, if a person moved or reassigned it. The work is kept. */
async function stillOurs(
  { api, config, store, log }: Deps,
  state: TaskState,
): Promise<Task | null> {
  let reason = 'moved_or_reassigned';
  try {
    const task = await api.task(state.task);
    if (task.status.category === 'in_progress' && task.assignee?.slug === config.agent) return task;
  } catch (error) {
    if (!isLost(error)) throw error;
    reason = messageOf(error);
  }
  log('warn', 'task_lost', { task: state.task, reason });
  store.clear();
  return null;
}
