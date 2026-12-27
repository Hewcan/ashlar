import { execFile } from 'node:child_process';
import { redact } from './log.ts';

export type Exec = (file: string, args: string[], cwd: string) => Promise<string>;

export class CommandError extends Error {}

/** Runs a short command without a shell and returns its trimmed standard output. */
export const run: Exec = (file, args, cwd) =>
  new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      {
        cwd,
        timeout: 5 * 60_000,
        maxBuffer: 32 * 1024 * 1024,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1', LC_ALL: 'C' },
      },
      (error, stdout, stderr) => {
        if (!error) return resolve(stdout.trim());
        const detail = redact(stderr.trim() || error.message).slice(-1500);
        const subcommand = args.find((arg) => /^[a-z][a-z-]*$/.test(arg)) ?? '';
        reject(new CommandError(`${file} ${subcommand}: ${detail}`));
      },
    );
  });
