import { sql } from 'drizzle-orm';
import pino from 'pino';
import { loadConfig } from '../config.ts';
import { createDb } from '../db/client.ts';
import { workerHeartbeats } from '../db/schema.ts';
import { deliverDue } from '../services/deliveries.ts';
import { announceCleanups } from '../services/cleanup.ts';
import { sendPending } from '../services/push.ts';
import { rollOverDueSprints } from '../services/sprints.ts';
import { configureLinks } from '../services/events.ts';
import { purgeOldRows } from './retention.ts';

const config = loadConfig();
const log = pino({ level: config.LOG_LEVEL });
const { db, pool } = createDb(config.DATABASE_URL, 5);
configureLinks(config.PUBLIC_URL, config.INTERNAL_API_URL);
const stop = new AbortController();
process.on('SIGTERM', () => stop.abort());
process.on('SIGINT', () => stop.abort());

/** Runs `task` right away and then every `intervalMs`, never overlapping with itself. */
async function every(
  name: string,
  intervalMs: number,
  task: () => Promise<unknown>,
): Promise<void> {
  while (!stop.signal.aborted) {
    try {
      await task();
    } catch (error) {
      log.error({ err: error, task: name }, 'Worker task failed');
    }
    await new Promise<void>((resolve) => {
      const timer = setTimeout(done, intervalMs);
      function done() {
        clearTimeout(timer);
        stop.signal.removeEventListener('abort', done);
        resolve();
      }
      stop.signal.addEventListener('abort', done);
      if (stop.signal.aborted) done();
    });
  }
}

async function heartbeat(): Promise<void> {
  const beat = { beatAt: sql`now()`, pid: process.pid };
  await db
    .insert(workerHeartbeats)
    .values({ name: 'main', ...beat })
    .onConflictDoUpdate({ target: workerHeartbeats.name, set: beat });
}

log.info('Worker started');
await Promise.all([
  every('heartbeat', 15_000, heartbeat),
  every('webhooks', 1_000, () => deliverDue(db, config, stop.signal)),
  every('sprints', 30_000, () => rollOverDueSprints(db)),
  every('cleanup', 60_000, () => announceCleanups(db)),
  every('push', 3_000, () => sendPending(db, config)),
  every('retention', 6 * 3_600_000, () => purgeOldRows(db)),
]);
await pool.end();
log.info('Worker stopped');
