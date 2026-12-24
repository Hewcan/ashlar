import pg from 'pg';

// Container healthcheck: healthy when the worker has written a recent heartbeat.
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const { rowCount } = await client.query(
  "select 1 from worker_heartbeats where name = 'main' and beat_at > now() - interval '60 seconds'",
);
await client.end();
process.exit(rowCount ? 0 : 1);
