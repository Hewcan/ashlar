import { existsSync } from 'node:fs';
import { appendFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
  type AgentCommand,
  type AgentOptions,
  agentEnv,
  buildHandoff,
  needsOutput,
  runAgent,
  type RunResult,
} from './agents.ts';
import type { AgentCli } from './config.ts';
import type { Deps } from './deps.ts';
import { forbiddenReason } from './forbidden.ts';
import * as git from './git.ts';
import { messageOf } from './log.ts';
import {
  formatAnswer,
  isAuthMessage,
  isQuotaMessage,
  noQuota,
  noSession,
  parseOutput,
} from './output.ts';
import type { TaskState } from './state.ts';

export interface AgentRun {
  /** Why the run is not valid. Null if the agent finished normally. */
  failure: string | null;
  status: RunResult['status'];
  cli: AgentCli;
  /** It failed because the account has no quota left. */
  quota: boolean;
  /** It failed because the CLI has no valid session. */
  auth: boolean;
  /** No quota or session, or Antigravity could not take over either: try again later. */
  postpone?: boolean;
  /** Empty if the output of the CLI is not being read. */
  answer: string;
  sessionId?: string;
  logFile?: string;
}

export const answerOf = ({ config }: Deps, run?: AgentRun) =>
  (config.report && run && formatAnswer(run.cli, run.answer)) || undefined;

export const withLog = (failure: string, run?: { logFile?: string }) =>
  run?.logFile ? `${failure}\n\nSalida del agente: \`${run.logFile}\`` : failure;

/** Runs the agent in the worktree of the task and says how it went. */
export async function launch(
  deps: Deps,
  state: TaskState,
  prompt: string,
  options: AgentOptions = {},
): Promise<AgentRun> {
  const { config, log } = deps;
  const cli = options.takeOver ? 'antigravity' : config.cli;
  const { result, stdout, stderr, logFile } = await execute(
    deps,
    state,
    deps.command(prompt, options),
    {
      name: cli,
      cwd: state.worktree,
      capture: needsOutput(config) || !!options.readOnly,
      timeoutMs: config.timeoutMs,
    },
  );
  const output = stdout === null ? null : parseOutput(cli, stdout);
  if (output?.sessionId) {
    log('info', 'agent_session', { task: state.task, session: output.sessionId });
  }
  let failure = output?.error ?? null;
  if (result.status === 'timeout') {
    failure = `El agente superó el tiempo máximo de ${config.timeoutMs / 60_000} minutos.`;
  } else if (result.status === 'aborted') {
    failure = 'El supervisor se detuvo mientras el agente trabajaba.';
  } else if (result.code !== 0) {
    failure = `El agente terminó con el código ${result.code ?? 'desconocido'}.`;
  }
  // Without the expected JSON, the message can be in either output. Never if the agent answered.
  const unread = !output?.sessionId && !output?.error;
  const message = unread ? `${stdout ?? ''}\n${stderr}`.slice(-4_000) : '';
  const exited = failure !== null && result.status === 'exited';
  const quota = exited && (output?.quota || isQuotaMessage(cli, message));
  const auth = exited && !quota && (output?.auth || isAuthMessage(cli, message));
  if (quota) failure = noQuota(cli);
  if (auth) failure = noSession(cli);
  return {
    failure,
    cli,
    quota,
    auth,
    postpone: quota || auth,
    status: result.status,
    answer: output?.answer ?? '',
    sessionId: output?.sessionId,
    logFile,
  };
}

/**
 * If Claude Code ran out of quota, Antigravity goes on in the same worktree. The task may have
 * been left at any point, so it gets the whole prompt and the state of the work.
 */
export async function withFallback(
  deps: Deps,
  state: TaskState,
  run: AgentRun,
  prompt: () => Promise<string>,
  options: Pick<AgentOptions, 'readOnly'> = {},
): Promise<AgentRun> {
  const { config, log } = deps;
  if (!run.quota || !config.fallback || config.cli !== 'claude') return run;
  log('warn', 'quota_exhausted', { task: state.task, cli: run.cli });
  const { repo, branch, worktree } = state;
  let second: AgentRun;
  try {
    const before = await git.snapshot(worktree);
    const marked = options.readOnly || (await git.wasHelped(repo, branch));
    // Before it starts, in case the service is killed while it works.
    if (!marked) await git.markHelped(repo, branch);
    const { status, diff } = await git.workSoFar(worktree, state.base);
    const commands = options.readOnly ? [] : config.allowedCommands;
    const handoff = buildHandoff(status, diff, commands);
    second = await launch(deps, state, `${await prompt()}\n\n${handoff}`, {
      ...options,
      takeOver: true,
    }).finally(async () => {
      if (!marked && (await git.snapshot(worktree)) === before)
        await git.unmarkHelped(repo, branch);
    });
  } catch (error) {
    // Such as a missing program: Claude Code will be able to go on later.
    const failure = messageOf(error);
    return {
      failure,
      status: 'exited',
      cli: 'antigravity',
      quota: false,
      auth: false,
      postpone: true,
      answer: '',
    };
  }
  return { ...second, postpone: second.failure !== null && second.status !== 'aborted' };
}

/** Commits what the agent left, unless the branch contains something that cannot be published. */
export async function commitWork(state: TaskState): Promise<string | null> {
  const forbidden = forbiddenReason([
    ...(await git.pendingFiles(state.worktree)),
    ...(await git.committedFiles(state.repo, state.branch, state.base)),
  ]);
  if (forbidden) return forbidden;
  await git.commitPending(state.worktree, state.branch, `${state.task}: ${state.title}`);
  return null;
}

interface ExecuteOptions {
  /** For the events and the name of the log. */
  name: string;
  cwd: string;
  /** Read the standard output, which otherwise goes straight to the log. */
  capture: boolean;
  timeoutMs: number;
}

export async function execute(
  { store, log, signal }: Deps,
  { task }: TaskState,
  command: AgentCommand,
  { name, cwd, capture, timeoutMs }: ExecuteOptions,
): Promise<{ result: RunResult; stdout: string | null; stderr: string; logFile: string }> {
  const time = new Date().toISOString().replace(/:/g, '');
  const logFile = join(store.logs, `${task}-${time}-${name}.log`);
  const outputFile = capture ? `${logFile}.out` : undefined;
  log('info', 'agent_started', { task, cli: name, logFile });
  const result = await runAgent(command, {
    cwd,
    env: agentEnv(process.env, join(store.dir, 'no-credentials')),
    logFile,
    outputFile,
    timeoutMs,
    signal,
  });
  log('info', 'agent_finished', { task, cli: name, ...result });
  // Until the standard output is added to it, the log only contains the errors. Without capture,
  // it already has both.
  const stderr = await readFile(logFile, 'utf8').catch(() => '');
  const stdout = outputFile ? await collectOutput(outputFile, logFile) : null;
  return { result, stdout, stderr, logFile };
}

/** Reads the standard output of the agent and moves it to its log, which is the file people read. */
async function collectOutput(outputFile: string, logFile: string): Promise<string> {
  // Without the file, the supervisor stopped before starting the agent.
  const stdout = existsSync(outputFile) ? await readFile(outputFile, 'utf8') : '';
  await appendFile(logFile, stdout);
  await rm(outputFile, { force: true });
  return stdout;
}
