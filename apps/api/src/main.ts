import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { createDb } from './db/client.ts';
import { ensureAdmin } from './services/auth.ts';

const config = loadConfig();
const { db, pool } = createDb(config.DATABASE_URL);
await ensureAdmin(db, config);

const web = await buildApp({ db, config }, 'web');
const agents = await buildApp({ db, config }, 'agents');
await web.listen({ host: config.HOST, port: config.WEB_PORT });
await agents.listen({ host: config.HOST, port: config.AGENT_PORT });

let closing = false;
async function shutdown(): Promise<void> {
  if (closing) return;
  closing = true;
  await Promise.all([web.close(), agents.close()]);
  await pool.end();
}
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());
