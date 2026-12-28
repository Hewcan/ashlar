import { existsSync } from 'node:fs';
import { appendFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
  type AgentCommand,
  type AgentOptions,
  agentEnv,
  runAgent,
  type RunResult,
} from './agents.ts';
import type { Deps } from './deps.ts';
import { forbiddenReason } from './forbidden.ts';
import * as git from './git.ts';
import { formatAnswer, parseOutput } from './output.ts';
import type { TaskState } from './state.ts';

export interface AgentRun {
  /** Why the run is not valid. Null if the agent finished normally. */
  failure: string | null;
  status: RunResult['status'];
  /** Empty if the output of the CLI is not being read. */
  answer: string;
  sessionId?: string;
  logFile: string;
}

export const answerOf = ({ config }: Deps, run?: AgentRun) =>
  (config.report && run && formatAnswer(config.cli, run.answer)) || undefined;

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
  const { result, stdout, logFile } = await execute(deps, state, deps.command(prompt, options), {
    name: config.cli,
    cwd: state.worktree,
    capture: config.report || config.review || !!options.readOnly,
    timeoutMs: config.timeoutMs,
  });
  const output = stdout === null ? null : parseOutput(config.cli, stdout);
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
  return {
    failure,
    status: result.status,
    answer: output?.answer ?? '',
    sessionId: output?.sessionId,
    logFile,
  };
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
): Promise<{ result: RunResult; stdout: string | null; logFile: string }> {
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
  return { result, stdout: outputFile ? await collectOutput(outputFile, logFile) : null, logFile };
}

/** Reads the standard output of the agent and moves it to its log, which is the file people read. */
async function collectOutput(outputFile: string, logFile: string): Promise<string> {
  // Without the file, the supervisor stopped before starting the agent.
  const stdout = existsSync(outputFile) ? await readFile(outputFile, 'utf8') : '';
  await appendFile(logFile, stdout);
  await rm(outputFile, { force: true });
  return stdout;
}
