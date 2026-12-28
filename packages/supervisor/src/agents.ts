import type { Comment, Task } from '@ashlar/shared';
import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync } from 'node:fs';
import type { Config } from './config.ts';

export interface AgentCommand {
  file: string;
  args: string[];
  /** Text for standard input. Without it, standard input is closed. */
  input?: string;
}

/** Non-interactive command line of each CLI. */
export function agentCommand(config: Config, prompt: string): AgentCommand {
  const { bin: file, extraArgs, skipPermissions } = config;
  // JSON separates the final answer from the rest. Without a report, the log stays readable.
  const format = config.report ? ['--output-format', 'json'] : [];
  switch (config.cli) {
    case 'claude': {
      const allowed = config.allowedCommands.flatMap((item) => [
        `Bash(${item})`,
        `Bash(${item} *)`,
      ]);
      const permissions = skipPermissions
        ? ['--dangerously-skip-permissions']
        : [
            '--permission-mode',
            'acceptEdits',
            ...(allowed.length ? ['--allowedTools', ...allowed] : []),
          ];
      const denied = ['--disallowedTools', 'Bash(git push)', 'Bash(git push *)', 'Bash(gh *)'];
      const args = ['-p', ...extraArgs, ...format, ...permissions, ...denied];
      return { file, args, input: prompt };
    }
    case 'antigravity': {
      const permissions = skipPermissions ? ['--dangerously-skip-permissions'] : [];
      return { file, args: [...extraArgs, ...format, ...permissions, '-p', prompt] };
    }
    case 'hermes': {
      const permissions = skipPermissions ? ['--yolo'] : [];
      const args = ['chat', ...extraArgs, ...permissions, '-Q', '--oneshot', '--query-file', '-'];
      return { file, args, input: prompt };
    }
  }
}

// Linux limits a single argument to 128 KiB, and Antigravity receives the prompt as one.
const MAX_PROMPT_BYTES = 100_000;
/** What the comments can take at least, however long the description is. */
const MIN_COMMENTS_BYTES = 50_000;

function clip(text: string, bytes: number): string {
  const buffer = Buffer.from(text);
  if (buffer.length <= bytes) return text;
  return `${buffer.subarray(0, bytes).toString()}\n\n[Texto recortado]`;
}

/** The most recent comments that fit, oldest first: the last ones say what to do now. */
function recentComments(comments: Comment[], bytes: number): string[] {
  const kept: string[] = [];
  let left = bytes;
  for (const { author, body } of comments.slice(-20).reverse()) {
    const text = `**${author.name}:**\n${body}`;
    const size = Buffer.byteLength(text);
    if (size > left && kept.length) break;
    kept.unshift(clip(text, left));
    left -= size;
    if (left <= 0) break;
  }
  if (kept.length < comments.length) kept.unshift('[Hay comentarios anteriores omitidos]');
  return kept;
}

export function buildPrompt(task: Task, comments: Comment[], branch: string): string {
  const request = [
    `Trabaja en la tarea ${task.key} de este repositorio, sin supervisión y hasta terminarla.`,
    `Estás en un git worktree propio, en la rama ${branch}. No cambies de rama.`,
    'Haz commit de tu trabajo. No hagas push, no abras ni fusiones pull requests y no cambies ' +
      'el estado de la tarea: lo hace el supervisor cuando termines.',
    'No añadas ni modifiques archivos .env, claves, credenciales, .claude/ ni .mcp.json: si ' +
      'aparecen en algún commit, no se publicará nada.',
    'Si no puedes completarla, explica el motivo y termina sin hacer commit.',
    `# ${task.title}`,
    task.description,
  ]
    .filter(Boolean)
    .join('\n\n');
  if (!comments.length) return clip(request, MAX_PROMPT_BYTES);
  const room = Math.max(MAX_PROMPT_BYTES - Buffer.byteLength(request), MIN_COMMENTS_BYTES);
  return [
    clip(request, MAX_PROMPT_BYTES - room),
    '# Comentarios, del más antiguo al más reciente',
    ...recentComments(comments, room),
  ].join('\n\n');
}

/**
 * Environment of the agent: without the credentials of the supervisor, and with git and gh
 * unable to find the ones stored on the machine. It prevents accidents, it is not a sandbox:
 * the agent runs as the same user.
 */
export function agentEnv(source: NodeJS.ProcessEnv, emptyDir: string): NodeJS.ProcessEnv {
  const secret =
    /^(ASHLAR_|SUPERVISOR_)|^(GH|GITHUB)(_ENTERPRISE)?_TOKEN$|^SSH_(AUTH_SOCK|ASKPASS)$/;
  const env = Object.fromEntries(Object.entries(source).filter(([name]) => !secret.test(name)));
  return {
    ...env,
    GH_CONFIG_DIR: emptyDir,
    GIT_TERMINAL_PROMPT: '0',
    GIT_SSH_COMMAND: 'false',
    // An empty helper discards the ones configured before it.
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'credential.helper',
    GIT_CONFIG_VALUE_0: '',
  };
}

export interface RunOptions {
  cwd: string;
  env: NodeJS.ProcessEnv;
  logFile: string;
  /** Receives the standard output. By default it goes to the log, with the errors. */
  outputFile?: string;
  timeoutMs: number;
  signal: AbortSignal;
  killAfterMs?: number;
}
export type RunResult =
  { status: 'exited'; code: number | null } | { status: 'timeout' } | { status: 'aborted' };

/** Runs the agent in its own process group, so that nothing it starts outlives it. */
export function runAgent(command: AgentCommand, options: RunOptions): Promise<RunResult> {
  const { cwd, env, logFile, outputFile, timeoutMs, signal, killAfterMs = 30_000 } = options;
  if (signal.aborted) return Promise.resolve({ status: 'aborted' });
  if (env.GH_CONFIG_DIR) mkdirSync(env.GH_CONFIG_DIR, { recursive: true });
  const log = openSync(logFile, 'a', 0o600);
  const output = outputFile ? openSync(outputFile, 'w', 0o600) : log;
  return new Promise((resolve, reject) => {
    const child = spawn(command.file, command.args, {
      cwd,
      env,
      detached: true,
      windowsHide: true,
      stdio: [command.input === undefined ? 'ignore' : 'pipe', output, log],
    });
    closeSync(log);
    if (output !== log) closeSync(output);

    const kill = (name: NodeJS.Signals) => {
      if (!child.pid) return;
      try {
        process.kill(-child.pid, name);
      } catch {
        child.kill(name);
      }
    };
    let stopped: 'timeout' | 'aborted' | undefined;
    let force: NodeJS.Timeout | undefined;
    const stop = (reason: 'timeout' | 'aborted') => {
      if (stopped) return;
      stopped = reason;
      kill('SIGTERM');
      force = setTimeout(() => kill('SIGKILL'), killAfterMs);
    };
    const abort = () => stop('aborted');
    const timer = setTimeout(() => stop('timeout'), timeoutMs);
    signal.addEventListener('abort', abort);
    const finish = () => {
      clearTimeout(timer);
      clearTimeout(force);
      signal.removeEventListener('abort', abort);
    };

    child.on('error', (error) => {
      finish();
      reject(error);
    });
    child.on('exit', (code) => {
      finish();
      kill('SIGKILL'); // Background processes it may have left, such as a dev server.
      resolve(stopped ? { status: stopped } : { status: 'exited', code });
    });
    // The agent may exit without reading everything.
    child.stdin?.on('error', () => {});
    child.stdin?.end(command.input);
  });
}
