import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { redact } from './log.ts';

export type Exec = (file: string, args: string[], cwd: string) => Promise<string>;

export class CommandError extends Error {}
/** Running the command again would give the same result. */
export class OutputTooLargeError extends CommandError {}

const MAX_OUTPUT_MB = 32;

/** Runs a short command without a shell and returns its trimmed standard output. */
export const run: Exec = (file, args, cwd) =>
  new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      {
        cwd,
        timeout: 5 * 60_000,
        maxBuffer: MAX_OUTPUT_MB * 1024 * 1024,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1', LC_ALL: 'C' },
      },
      (error, stdout, stderr) => {
        if (!error) return resolve(stdout.trim());
        const subcommand = args.find((arg) => /^[a-z][a-z-]*$/.test(arg)) ?? '';
        if ((error as NodeJS.ErrnoException).code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
          const reason = `la salida supera ${MAX_OUTPUT_MB} MB`;
          return reject(new OutputTooLargeError(`${file} ${subcommand}: ${reason}`));
        }
        // Node blames the program when what is missing is the folder.
        const message = existsSync(cwd) ? error.message : `no existe la carpeta ${cwd}`;
        const detail = redact(stderr.trim() || message).slice(-1500);
        reject(new CommandError(`${file} ${subcommand}: ${detail}`));
      },
    );
  });
