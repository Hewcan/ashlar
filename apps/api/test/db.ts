import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { createDb } from '../src/db/client.ts';

export const ADMIN_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://ashlar:ashlar@127.0.0.1:54329/postgres';
export const TEMPLATE = 'ashlar_test_template';

export function urlFor(database: string): string {
  const url = new URL(ADMIN_URL);
  url.pathname = `/${database}`;
  return url.href;
}

async function admin(sql: string): Promise<void> {
  const client = new pg.Client({ connectionString: ADMIN_URL });
  await client.connect();
  await client.query(sql);
  await client.end();
}

export async function createTestDb(template = TEMPLATE) {
  const name = `ashlar_test_${randomBytes(6).toString('hex')}`;
  await admin(`create database ${name} template ${template}`);
  const { db, pool } = createDb(urlFor(name));
  return {
    db,
    pool,
    async drop() {
      await pool.end();
      await admin(`drop database ${name} with (force)`);
    },
  };
}
