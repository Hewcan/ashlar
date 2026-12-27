import { describe, expect, it } from 'vitest';
import { client, setupApp } from './helpers.ts';

const { admin, agents, web } = await setupApp();
for (const key of ['WEB', 'OPS', 'SEC']) await admin.post('/boards', { key, name: key });

const createKey = async (input: object) => (await admin.post('/api-keys', input)).body;
const using = (secret: string) => client(agents, { authorization: `Bearer ${secret}` });
const newTask = async (board = 'WEB', extra: object = {}) =>
  (await admin.post('/tasks', { board, title: 'Tarea', ...extra })).body;

const claude = await createKey({ name: 'Claude', agent: 'claude-code', allBoards: 'write' });
const hermes = await createKey({ name: 'Hermes', agent: 'hermes', allBoards: 'write' });
const n8n = await createKey({
  name: 'n8n',
  boards: [
    { board: 'WEB', scope: 'admin' },
    { board: 'OPS', scope: 'read' },
  ],
});

describe('API keys', () => {
  it('shows the secret once and never the hash', async () => {
    expect(claude.secret).toMatch(/^ash_[\w-]{43}$/);
    const list = JSON.stringify((await admin.get('/api-keys')).body);
    expect(list).toContain(claude.apiKey.prefix);
    expect(list).not.toContain(claude.secret);
    expect(list).not.toMatch(/hash/i);
  });

  it('separates both ports', async () => {
    expect((await client(agents).get('/me')).status).toBe(401);
    expect((await using('ash_wrong').get('/me')).status).toBe(401);
    expect((await using(claude.secret).get('/me')).body).toMatchObject({ agent: 'claude-code' });
    expect((await client(agents, { 'x-api-key': claude.secret }).get('/me')).status).toBe(200);
    expect(
      (await client(web, { authorization: `Bearer ${claude.secret}` }).get('/me')).status,
    ).toBe(401);
    expect((await using(claude.secret).get('/api-keys')).status).toBe(404);
  });

  it('enforces permissions per board', async () => {
    const key = using(n8n.secret);
    expect((await key.get('/boards')).body.map((b: { key: string }) => b.key)).toEqual([
      'OPS',
      'WEB',
    ]);
    expect((await key.get('/boards/SEC')).status).toBe(404);
    expect((await key.post('/tasks', { board: 'OPS', title: 'x' })).status).toBe(403);
    expect((await key.post('/tasks', { board: 'WEB', title: 'x' })).status).toBe(201);
    expect((await key.patch('/boards/WEB', { name: 'Web 2' })).status).toBe(200);
    expect((await key.post('/boards', { key: 'NEW', name: 'x' })).status).toBe(403);
    const secret = await newTask('SEC');
    expect((await key.get(`/tasks/${secret.key}`)).status).toBe(404);
    expect(JSON.stringify((await key.get('/tasks')).body)).not.toContain('SEC-');
    expect((await using(claude.secret).patch('/boards/WEB', { name: 'x' })).status).toBe(403);
  });

  it('signs changes as the agent', async () => {
    const task = await newTask();
    await using(claude.secret).post(`/tasks/${task.key}/comments`, { body: 'hecho' });
    await using(n8n.secret).post(`/tasks/${task.key}/comments`, { body: 'aviso' });
    const comments = (await admin.get(`/tasks/${task.key}/comments`)).body;
    expect(comments.map((c: { author: object }) => c.author)).toEqual([
      { type: 'agent', name: 'Claude Code' },
      { type: 'api_key', name: 'n8n' },
    ]);
    const path = `/tasks/${task.key}/comments/${comments[0].id}`;
    expect((await using(hermes.secret).delete(path)).status).toBe(403);
    expect((await admin.delete(path)).status).toBe(200);
  });

  it('rotates with and without grace, expires and revokes', async () => {
    const key = await createKey({ name: 'Temporal', allBoards: 'read' });
    const second = (await admin.post(`/api-keys/${key.apiKey.id}/rotate`, { graceHours: 1 })).body;
    expect((await using(key.secret).get('/me')).status).toBe(200);
    expect((await using(second.secret).get('/me')).status).toBe(200);
    const third = (await admin.post(`/api-keys/${key.apiKey.id}/rotate`, {})).body;
    expect((await using(key.secret).get('/me')).status).toBe(401);
    expect((await using(second.secret).get('/me')).status).toBe(401);
    await admin.patch(`/api-keys/${key.apiKey.id}`, { expiresAt: '2020-01-01T00:00:00Z' });
    expect((await using(third.secret).get('/me')).status).toBe(401);
    await admin.patch(`/api-keys/${key.apiKey.id}`, { expiresAt: null });
    expect((await using(third.secret).get('/me')).status).toBe(200);
    await admin.post(`/api-keys/${key.apiKey.id}/revoke`);
    expect((await using(third.secret).get('/me')).status).toBe(401);
    expect((await admin.post(`/api-keys/${key.apiKey.id}/rotate`, {})).body.code).toBe(
      'key_revoked',
    );
    // The name becomes available again.
    expect((await admin.post('/api-keys', { name: 'temporal', allBoards: 'read' })).status).toBe(
      201,
    );
  });

  it('rejects keys without access', async () => {
    expect((await admin.post('/api-keys', { name: 'x' })).status).toBe(400);
    const unknown = await admin.post('/api-keys', {
      name: 'x',
      boards: [{ board: 'ZZ', scope: 'read' }],
    });
    expect(unknown.body.code).toBe('unknown_board');
  });
});

describe('claiming tasks', () => {
  it('lets exactly one agent win', async () => {
    const task = await newTask();
    const keys = [claude, hermes, claude, hermes, claude, hermes];
    const results = await Promise.all(
      keys.map((k) => using(k.secret).post(`/tasks/${task.key}/claim`)),
    );
    const winners = results.filter((r) => r.status === 200).map((r) => r.body.assignee.slug);
    expect(new Set(winners).size).toBe(1);
    expect(winners).toHaveLength(3);
    const loser = results.find((r) => r.status === 409)!;
    expect(loser.body.code).toBe('already_claimed');
    expect(loser.body.holder).toMatch(/Claude Code|Hermes Agent/);
    const saved = (await admin.get(`/tasks/${task.key}`)).body;
    expect(saved.status.category).toBe('in_progress');
    const history = (await admin.get(`/tasks/${task.key}/activity`)).body;
    expect(history.filter((e: { action: string }) => e.action === 'claimed')).toHaveLength(1);
  });

  it('respects a previous assignment and finished work', async () => {
    const reserved = await newTask('WEB', { assignee: 'hermes' });
    expect((await using(claude.secret).post(`/tasks/${reserved.key}/claim`)).status).toBe(409);
    expect((await using(hermes.secret).post(`/tasks/${reserved.key}/claim`)).status).toBe(200);
    const done = await newTask('WEB', { status: 'Finalizado' });
    expect((await using(claude.secret).post(`/tasks/${done.key}/claim`)).body.code).toBe(
      'not_claimable',
    );
    const blocked = await newTask('WEB', { status: 'Bloqueado' });
    expect((await using(claude.secret).post(`/tasks/${blocked.key}/claim`)).body.code).toBe(
      'not_claimable',
    );
    const task = await newTask();
    expect((await using(n8n.secret).post(`/tasks/${task.key}/claim`)).body.code).toBe(
      'not_an_agent',
    );
    expect((await admin.post(`/tasks/${task.key}/claim`)).body.assignee.slug).toBe('user');
  });

  it('lets the agent block its task and claim it again once it is back in "to do"', async () => {
    const agent = using(claude.secret);
    const { key } = await newTask();
    const claimed = (await agent.post(`/tasks/${key}/claim`)).body;
    const change = { status: 'Bloqueado', version: claimed.version };
    // A comment must not count as a concurrent change.
    await agent.post(`/tasks/${key}/comments`, { body: 'No he podido' });
    expect((await agent.patch(`/tasks/${key}`, change)).body).toMatchObject({
      status: { category: 'blocked' },
      assignee: { slug: 'claude-code' },
    });
    expect((await agent.patch(`/tasks/${key}`, change)).body.code).toBe('version_conflict');
    await admin.post(`/tasks/${key}/move`, { status: 'Por hacer' });
    expect((await agent.post(`/tasks/${key}/claim`)).body).toMatchObject({
      status: { category: 'in_progress' },
      assignee: { slug: 'claude-code' },
    });
  });

  it('releases tasks', async () => {
    const task = await newTask();
    await using(claude.secret).post(`/tasks/${task.key}/claim`);
    expect((await using(hermes.secret).post(`/tasks/${task.key}/release`)).body.code).toBe(
      'not_holder',
    );
    const released = (await using(claude.secret).post(`/tasks/${task.key}/release`)).body;
    expect(released).toMatchObject({ assignee: null, status: { category: 'todo' } });
  });
});

describe('documentation and audit', () => {
  it('publishes OpenAPI on both ports', async () => {
    const headers = { authorization: `Bearer ${claude.secret}` };
    const response = await agents.inject({ url: '/openapi.json', headers });
    const spec = response.json();
    expect(spec.openapi).toBe('3.1.0');
    expect(Object.keys(spec.paths)).toContain('/api/v1/tasks/{key}/claim');
    expect(Object.keys(spec.paths)).not.toContain('/api/v1/api-keys');
    expect(spec.components.schemas.Task.properties.key).toBeDefined();
    expect((await agents.inject({ url: '/openapi.json' })).statusCode).toBe(401);
    expect((await web.inject({ url: '/docs/' })).headers.location).toBe('/login');
  });

  it('records administrative actions without values', async () => {
    const entries = (await admin.get('/audit?limit=200')).body;
    const created = entries.find((e: { action: string }) => e.action === 'api_key.create');
    expect(created).toMatchObject({ actor: { type: 'user', name: 'admin' } });
    expect(created.fields).toContain('name');
    expect(entries.some((e: { action: string }) => e.action === 'auth.login')).toBe(true);
    expect(JSON.stringify(entries)).not.toContain('correct-horse');
  });

  it('limits requests per key', async () => {
    const { secret } = await createKey({ name: 'Ruidosa', allBoards: 'read' });
    let status = 0;
    for (let i = 0; i < 305 && status !== 429; i++) ({ status } = await using(secret).get('/me'));
    expect(status).toBe(429);
    expect((await using(claude.secret).get('/me')).status).toBe(200);
  });
});
