import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { ADMIN_URL } from './db.ts';

const ROOT = join(import.meta.dirname, '../../..');

/** Runs `npm run e2e:local`, and sends `signal` when the output matches `when`. */
async function e2eLocal(args: string[], when?: RegExp, signal?: NodeJS.Signals) {
  const child = spawn(process.execPath, ['--import', 'tsx', 'e2e/local.ts', ...args], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  const read = (chunk: Buffer) => {
    output += chunk;
    if (when?.test(output) && !child.killed) child.kill(signal);
  };
  child.stdout.on('data', read);
  child.stderr.on('data', read);
  // Its servers share the output, so "close" also proves that none of them is left.
  const [code] = await once(child, 'close');
  return { code, output, database: /Database: (\w+)/.exec(output)?.[1] };
}

async function exists(database?: string): Promise<boolean> {
  expect(database).toMatch(/^ashlar_e2e_\d+$/);
  const client = new pg.Client({ connectionString: ADMIN_URL });
  await client.connect();
  const { rowCount } = await client.query('select 1 from pg_database where datname = $1', [
    database,
  ]);
  await client.end();
  return rowCount === 1;
}

// "--list" starts everything but opens no browser.
describe('npm run e2e:local', { timeout: 90_000 }, () => {
  it('leaves no processes if it is killed, and the next run drops its database', async () => {
    const killed = await e2eLocal(['--list'], /Ashlar: http/, 'SIGKILL');
    expect(killed.code).toBeNull();
    expect(await exists(killed.database)).toBe(true);

    const next = await e2eLocal(['--list']);
    expect(next.output).toContain('kanban.spec.ts');
    expect(next.code).toBe(0);
    expect(await exists(next.database)).toBe(false);
  });

  it('cleans up when it is stopped', async () => {
    const { code, output, database } = await e2eLocal(['--list'], /Ashlar: http/, 'SIGTERM');
    expect(output).toContain('Stopped by SIGTERM');
    expect(code).toBe(1);
    expect(await exists(database)).toBe(false);
  });

  it('fails and cleans up when Playwright fails', async () => {
    const { code, database } = await e2eLocal(['--project=missing']);
    expect(code).toBe(1);
    expect(await exists(database)).toBe(false);
  });

  it('refuses a second run in the same folder', async () => {
    const runs = await Promise.all([e2eLocal(['--list']), e2eLocal(['--list'])]);
    const [first, second] = runs.sort((a, b) => a.code - b.code);
    expect([first!.code, second!.code]).toEqual([0, 1]);
    expect(second!.output).toContain('already running in this folder');
  });
});
