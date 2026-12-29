// npm run e2e:local [-- <arguments of "playwright test">]
// Runs Playwright against a throwaway instance: its own database, free ports, no .env. The API
// serves a build of the web, as in production.
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import pg from 'pg';
import { runMigrations } from '../apps/api/src/db/migrate.ts';
import { ADMIN_URL, urlFor } from '../apps/api/test/db.ts';

const ROOT = join(import.meta.dirname, '..');
const API = join(ROOT, 'apps/api');
const WEB_DIST = join(ROOT, 'node_modules/.cache/e2e-web');
const PASSWORD = 'ashlar-dev-password';
const DB_PREFIX = 'ashlar_e2e_';
const LOCK_CLASS = 727_002;

const stop = new AbortController();
for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.on(name, () => stop.abort(new Error(`Stopped by ${name}`)));
}

/** Runs a command to the end. If the run is stopped, waits until the command has exited. */
async function run(file: string, args: string[], env = process.env): Promise<number> {
  stop.signal.throwIfAborted();
  const child = spawn(file, args, { cwd: ROOT, env, stdio: 'inherit' });
  let force: NodeJS.Timeout | undefined;
  const abort = () => {
    child.kill('SIGINT');
    force = setTimeout(() => child.kill('SIGKILL'), 10_000);
  };
  stop.signal.addEventListener('abort', abort);
  try {
    const [code] = await once(child, 'exit');
    stop.signal.throwIfAborted();
    return code ?? 1;
  } finally {
    clearTimeout(force);
    stop.signal.removeEventListener('abort', abort);
  }
}

async function npmRun(...args: string[]): Promise<void> {
  if (await run('npm', ['run', '--silent', ...args])) throw new Error(`npm run ${args[0]} failed`);
}

async function connect(): Promise<pg.Client> {
  const client = new pg.Client({ connectionString: ADMIN_URL });
  // Losing the connection must not skip the cleanup: the next query fails instead.
  client.on('error', () => undefined);
  await client.connect();
  return client;
}

async function tryLock(client: pg.Client, id: number): Promise<boolean> {
  const { rows } = await client.query('select pg_try_advisory_lock($1, $2) as ok', [
    LOCK_CLASS,
    id,
  ]);
  return rows[0].ok;
}

/** Each run holds the lock of its database, so one without a lock was left by a killed run. */
async function dropAbandoned(client: pg.Client): Promise<void> {
  const { rows } = await client.query<{ datname: string }>(
    'select datname from pg_database where starts_with(datname, $1)',
    [DB_PREFIX],
  );
  for (const { datname } of rows) {
    const id = Number(datname.slice(DB_PREFIX.length));
    if (!Number.isInteger(id) || !(await tryLock(client, id))) continue;
    await client.query(`drop database if exists "${datname}" with (force)`);
    await client.query('select pg_advisory_unlock($1, $2)', [LOCK_CLASS, id]);
  }
}

// shortcut: another program can take the ports before the API does; it then fails with EADDRINUSE.
async function freePorts(count: number): Promise<number[]> {
  const servers = Array.from({ length: count }, () => createServer().listen(0, '127.0.0.1'));
  await Promise.all(servers.map((server) => once(server, 'listening')));
  const ports = servers.map((server) => (server.address() as AddressInfo).port);
  await Promise.all(servers.map((server) => once(server.close(), 'close')));
  return ports;
}

// The channel closes even if this process is killed, and the server goes with it.
const EXIT_WITH_PARENT =
  'data:text/javascript,process.on("disconnect",()=>process.exit());process.channel.unref()';

function startServer(name: string, script: string, env: NodeJS.ProcessEnv): ChildProcess {
  const child = spawn(process.execPath, ['--import', 'tsx', '--import', EXIT_WITH_PARENT, script], {
    cwd: API,
    env,
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });
  child.on('error', (error) => stop.abort(error));
  child.on('exit', (code) => stop.abort(new Error(`The ${name} exited with code ${code}`)));
  return child;
}

async function waitUntilReady(url: string): Promise<void> {
  const deadline = Date.now() + 60_000;
  for (;;) {
    stop.signal.throwIfAborted();
    const response = await fetch(`${url}/health/ready`).catch(() => null);
    if (response?.ok) return;
    if (Date.now() > deadline) throw new Error('The API did not start in 60 seconds');
    await sleep(200);
  }
}

async function main(): Promise<number> {
  let startedPostgres = false;
  const client = await connect().catch(async () => {
    startedPostgres = true;
    await npmRun('db:up');
    return connect();
  });
  const servers: ChildProcess[] = [];
  const id = createHash('sha256').update(ROOT).digest().readUInt32BE() >>> 1;
  const database = `${DB_PREFIX}${id}`;
  let locked = false;
  try {
    // Two runs in one folder would also share test-results.
    locked = await tryLock(client, id);
    if (!locked) throw new Error('Another e2e:local is already running in this folder');
    await dropAbandoned(client);
    await npmRun('build', '-w', '@ashlar/web', '--', '--outDir', WEB_DIST, '--emptyOutDir');

    console.log(`Database: ${database}`);
    await client.query(`create database ${database}`);
    await runMigrations(urlFor(database));

    const [webPort, agentPort] = await freePorts(2);
    const url = `http://127.0.0.1:${webPort}`;
    // Nothing else is inherited, so that no real secret or address reaches the servers.
    const env = {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      DATABASE_URL: urlFor(database),
      APP_SECRET: randomBytes(32).toString('hex'),
      ADMIN_PASSWORD: PASSWORD,
      PUBLIC_URL: url,
      HOST: '127.0.0.1',
      WEB_PORT: String(webPort),
      AGENT_PORT: String(agentPort),
      WEB_DIST,
      // The whole suite runs from one address in under a minute.
      RATE_LIMIT_MAX: '10000',
      LOG_LEVEL: 'error',
    };
    stop.signal.throwIfAborted();
    servers.push(startServer('API', 'src/main.ts', env));
    servers.push(startServer('worker', 'src/worker/main.ts', env));
    await waitUntilReady(url);
    console.log(`Ashlar: ${url}`);

    const playwright = join(ROOT, 'node_modules/@playwright/test/cli.js');
    return await run(process.execPath, [playwright, 'test', ...process.argv.slice(2)], {
      ...process.env,
      E2E_URL: url,
      E2E_PASSWORD: PASSWORD,
    });
  } finally {
    // Nothing in them is worth a graceful shutdown.
    for (const server of servers) server.kill('SIGKILL');
    if (locked) await client.query(`drop database if exists ${database} with (force)`);
    const { rowCount: others } = await client.query(
      "select 1 from pg_stat_activity where backend_type = 'client backend' and pid <> pg_backend_pid()",
    );
    await client.end();
    // Another run or a development server may have started using it.
    if (startedPostgres && !others) {
      const compose = ['compose', '-f', 'deploy/compose.dev.yml', 'stop'];
      await once(spawn('docker', compose, { cwd: ROOT, stdio: 'inherit' }), 'exit');
    }
  }
}

try {
  process.exit(await main());
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
