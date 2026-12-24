import { createDb } from './db/client.ts';
import { randomToken } from './lib/crypto.ts';
import { setPassword } from './services/auth.ts';

// Recovery tool: sets a random administrator password and closes every session.
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const { db, pool } = createDb(url, 1);
const password = randomToken(15);
await setPassword(db, password);
await pool.end();
console.log(`New administrator password: ${password}`);
