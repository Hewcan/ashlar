import pg from 'pg';
import { runMigrations } from '../src/db/migrate.ts';
import { ADMIN_URL, TEMPLATE, urlFor } from './db.ts';

/** Migrates one template database; each test file then clones it in milliseconds. */
export default async function setup() {
  const client = new pg.Client({ connectionString: ADMIN_URL });
  await client.connect();
  const { rows } = await client.query<{ datname: string }>(
    "select datname from pg_database where datname like 'ashlar\\_test\\_%'",
  );
  for (const { datname } of rows) await client.query(`drop database "${datname}" with (force)`);
  await client.query(`create database ${TEMPLATE}`);
  await client.end();
  await runMigrations(urlFor(TEMPLATE));
}
