import { afterAll } from 'vitest';
import { buildApp, type App } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { ensureAdmin } from '../src/services/auth.ts';
import { createTestDb } from './db.ts';

export const PASSWORD = 'correct-horse-battery';

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

export function client(app: App, headers: Record<string, string> = {}) {
  const call = async (method: Method, path: string, body?: unknown) => {
    const response = await app.inject({
      method,
      url: path.startsWith('/health') ? path : `/api/v1${path}`,
      headers,
      ...(body === undefined ? {} : { payload: body as object }),
    });
    // Tests assert on concrete fields, so an untyped body keeps them readable.
    // oxlint-disable-next-line typescript/no-explicit-any
    const json: any = response.body ? JSON.parse(response.body) : undefined;
    return { status: response.statusCode, body: json, headers: response.headers };
  };
  return {
    get: (path: string) => call('GET', path),
    post: (path: string, body?: unknown) => call('POST', path, body),
    patch: (path: string, body?: unknown) => call('PATCH', path, body),
    put: (path: string, body?: unknown) => call('PUT', path, body),
    delete: (path: string) => call('DELETE', path),
  };
}

export async function setupApp(env: Record<string, string> = {}) {
  const database = await createTestDb();
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'unused',
    APP_SECRET: 'test-secret-test-secret-test-secret',
    ADMIN_PASSWORD: PASSWORD,
    PUBLIC_URL: 'http://ashlar.test',
    ...env,
  });
  const deps = { db: database.db, config };
  await ensureAdmin(database.db, config);
  const web = await buildApp(deps, 'web');
  const agents = await buildApp(deps, 'agents');
  const login = await client(web).post('/auth/login', { username: 'admin', password: PASSWORD });
  const cookie = String(login.headers['set-cookie']).split(';')[0]!;
  afterAll(async () => {
    await Promise.all([web.close(), agents.close()]);
    await database.drop();
  });
  return { ...deps, web, agents, admin: client(web, { cookie }), anonymous: client(web) };
}
