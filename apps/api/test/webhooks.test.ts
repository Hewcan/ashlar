import { createHmac } from 'node:crypto';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { isAllowed } from '../src/lib/outbound.ts';
import { deliverDue, MAX_ATTEMPTS, retryDelay } from '../src/services/deliveries.ts';
import { client, setupApp } from './helpers.ts';

const received: { headers: IncomingHttpHeaders; body: string }[] = [];
let answer = 200;
const receiver = createServer((request, response) => {
  let body = '';
  request.on('data', (chunk) => (body += chunk));
  request.on('end', () => {
    received.push({ headers: request.headers, body });
    response.writeHead(answer, answer === 302 ? { location: '/elsewhere' } : {}).end('answer');
  });
});
await new Promise<void>((resolve) => receiver.listen(0, '127.0.0.1', resolve));
afterAll(() => void receiver.close());
const host = `127.0.0.1:${(receiver.address() as AddressInfo).port}`;
const url = `http://${host}/hook`;

const { admin, agents, db, config } = await setupApp({
  WEBHOOK_ALLOWED_HOSTS: `${host},hooks.example.com`,
  N8N_URL: 'http://n8n:5678',
});
const flush = () => deliverDue(db, config);

let count = 0;
async function setup(rules: object[]) {
  const key = `B${++count}`;
  const input = {
    key,
    name: key,
    agent: 'claude-code',
    repoPath: '/srv/b',
    remoteUrl: 'git@x:b.git',
  };
  const board = (await admin.post('/boards', input)).body;
  const created = (await admin.post(`/boards/${key}/webhooks`, { name: 'n8n', url, rules })).body;
  const status = (name: string) => board.statuses.find((s: { name: string }) => s.name === name).id;
  const task = async (extra: object = {}) =>
    (await admin.post('/tasks', { board: key, title: 'Tarea', ...extra })).body;
  const deliveries = async (query = '') =>
    (await admin.get(`/boards/${key}/deliveries${query}`)).body;
  return { key, status, task, deliveries, secret: created.secret, id: created.webhook.id };
}

beforeEach(async () => {
  await db.execute(sql`delete from webhook_deliveries`);
  received.length = 0;
  answer = 200;
});

describe('webhooks', () => {
  it('delivers a signed payload with the board settings', async () => {
    const b = await setup([]);
    await admin.patch(`/boards/${b.key}/webhooks/${b.id}`, {
      rules: [{ event: 'task.status_changed', toStatusId: b.status('En curso') }],
    });
    const task = await b.task();
    await admin.post(`/tasks/${task.key}/move`, { status: 'Por hacer' });
    await admin.post(`/tasks/${task.key}/move`, { status: 'En curso' });
    await flush();
    expect(received).toHaveLength(1);
    const { headers, body } = received[0]!;
    const [, t, v1] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(String(headers['x-ashlar-signature']))!;
    expect(createHmac('sha256', b.secret).update(`${t}.${body}`).digest('hex')).toBe(v1);
    const payload = JSON.parse(body);
    expect(headers['x-ashlar-event-id']).toBe(payload.id);
    expect(payload).toMatchObject({
      type: 'task.status_changed',
      actor: { type: 'user' },
      board: { agent: 'claude-code', repoPath: '/srv/b', defaultBranch: 'main' },
      task: { key: task.key, branchName: `task/${task.key}-tarea`, branch: null },
      change: { from: { name: 'Por hacer' }, to: { name: 'En curso' } },
    });
    expect((await b.deliveries())[0]).toMatchObject({
      status: 'delivered',
      attempts: 1,
      responseStatus: 200,
    });
  });

  it('applies label, assignee and origin conditions', async () => {
    const b = await setup([]);
    const label = (await admin.post(`/boards/${b.key}/labels`, { name: 'IA', color: '#111111' }))
      .body;
    await admin.patch(`/boards/${b.key}/webhooks/${b.id}`, {
      rules: [
        {
          event: 'task.status_changed',
          fromStatusId: b.status('Por hacer'),
          labelId: label.id,
          assignee: 'hermes',
        },
      ],
    });
    const match = { status: 'Por hacer', labels: ['IA'], assignee: 'hermes' };
    const cases = [
      match,
      { ...match, labels: [] },
      { ...match, assignee: null },
      { ...match, status: 'Backlog' },
    ];
    for (const extra of cases) {
      const task = await b.task(extra);
      await admin.post(`/tasks/${task.key}/move`, { status: 'En curso' });
    }
    expect(await b.deliveries()).toHaveLength(1);
  });

  it('separates updates from status changes and sends comments', async () => {
    const b = await setup([
      { event: 'task.created' },
      { event: 'task.updated' },
      { event: 'task.status_changed' },
      { event: 'comment.added' },
    ]);
    const task = await b.task();
    await admin.patch(`/tasks/${task.key}`, { title: 'Otro', status: 'En curso' });
    await admin.post(`/tasks/${task.key}/comments`, { body: 'hola' });
    const events = (await b.deliveries()).map((d: { event: string }) => d.event).reverse();
    expect(events).toEqual([
      'task.created',
      'task.status_changed',
      'task.updated',
      'comment.added',
    ]);
  });

  it('records and announces edited and deleted comments', async () => {
    const b = await setup([{ event: 'task.updated' }]);
    const task = await b.task();
    const path = `/tasks/${task.key}`;
    const comment = (await admin.post(`${path}/comments`, { body: 'hola' })).body;
    await admin.patch(`${path}/comments/${comment.id}`, { body: 'adiós' });
    // Saving the same text changes nothing.
    await admin.patch(`${path}/comments/${comment.id}`, { body: 'adiós' });
    await admin.delete(`${path}/comments/${comment.id}`);

    expect((await admin.get(path)).body.version).toBe(task.version + 2);
    const history = (await admin.get(`${path}/activity`)).body;
    expect(history.slice(0, 2)).toMatchObject([
      { action: 'updated', changes: [{ field: 'comment', from: null, to: 'deleted' }] },
      { action: 'updated', changes: [{ field: 'comment', from: null, to: 'edited' }] },
    ]);
    await flush();
    const payloads = received.map(({ body }) => JSON.parse(body));
    expect(payloads).toHaveLength(2);
    for (const [to, body] of [
      ['edited', 'adiós'],
      ['deleted', ''],
    ]) {
      expect(payloads).toContainEqual(
        expect.objectContaining({
          type: 'task.updated',
          changes: [{ field: 'comment', to }],
          comment: expect.objectContaining({ id: comment.id, body }),
        }),
      );
    }
  });

  it('records and announces a new category in every task of the status', async () => {
    const b = await setup([{ event: 'task.updated' }]);
    const task = await b.task({ status: 'Por revisar' });
    await b.task({ status: 'En curso' });
    const path = `/boards/${b.key}/statuses/${b.status('Por revisar')}`;
    await admin.patch(path, { name: 'Revisado' });
    expect(await b.deliveries()).toHaveLength(0);

    expect((await admin.patch(path, { category: 'done' })).status).toBe(200);
    const done = (await admin.get(`/tasks/${task.key}`)).body;
    expect(done).toMatchObject({ version: task.version + 1, updatedAt: task.updatedAt });
    expect(done.doneAt).not.toBeNull();
    // Without a sprint, because of its new category: a second change, made by the system.
    await admin.patch(path, { category: 'backlog' });
    expect((await admin.get(`/tasks/${task.key}`)).body).toMatchObject({
      version: task.version + 3,
      doneAt: null,
      sprint: null,
    });
    const history = (await admin.get(`/tasks/${task.key}/activity`)).body;
    expect(history.slice(0, 3)).toMatchObject([
      { actor: { type: 'system' }, changes: [{ field: 'sprint', to: null }] },
      {
        actor: { type: 'user' },
        changes: [{ field: 'statusCategory', from: 'done', to: 'backlog' }],
      },
      { changes: [{ field: 'statusCategory', from: 'review', to: 'done' }] },
    ]);
    const deliveries = await b.deliveries();
    expect(deliveries.map((d: { task: string }) => d.task)).toEqual(Array(3).fill(task.key));
  });

  it('announces deleted and restored tasks, but nothing while they are in the trash', async () => {
    const events = ['task.updated', 'task.status_changed', 'task.deleted'];
    const b = await setup(events.map((event) => ({ event })));
    const task = await b.task({ status: 'Por revisar' });
    await admin.delete(`/tasks/${task.key}`);
    const removed = `/boards/${b.key}/statuses/${b.status('Por revisar')}/delete`;
    expect((await admin.post(removed, { moveTo: b.status('Por hacer') })).status).toBe(200);
    const restored = await admin.post(`/tasks/${task.key}/restore`);
    expect(restored.body.status.name).toBe('Por hacer');
    await flush();
    const payloads = received
      .map(({ body }) => JSON.parse(body))
      .sort((x, y) => x.occurredAt.localeCompare(y.occurredAt));
    expect(payloads).toMatchObject([
      { type: 'task.deleted', task: { key: task.key, status: { name: 'Por revisar' } } },
      { type: 'task.updated', changes: [{ field: 'deletedAt', to: null }] },
    ]);
  });

  it('can ignore the changes made by one API key', async () => {
    const b = await setup([]);
    const key = (await admin.post('/api-keys', { name: 'n8n', allBoards: 'write' })).body;
    await admin.patch(`/boards/${b.key}/webhooks/${b.id}`, {
      rules: [{ event: 'task.updated', ignoreApiKeyId: key.apiKey.id }],
    });
    const task = await b.task();
    const n8n = client(agents, { authorization: `Bearer ${key.secret}` });
    await n8n.patch(`/tasks/${task.key}`, { title: 'desde n8n' });
    expect(await b.deliveries()).toHaveLength(0);
    await admin.patch(`/tasks/${task.key}`, { title: 'desde la web' });
    expect(await b.deliveries()).toHaveLength(1);
  });

  it('retries with backoff, gives up and allows resending', async () => {
    const b = await setup([{ event: 'task.created' }]);
    answer = 500;
    await b.task();
    await flush();
    await flush();
    const [first] = await b.deliveries();
    expect(first).toMatchObject({ status: 'pending', attempts: 1, error: 'HTTP 500' });
    const wait = +new Date(first.nextAttemptAt) - Date.now();
    expect(wait).toBeGreaterThan(25_000);
    for (let i = 1; i < MAX_ATTEMPTS; i++) {
      await db.execute(
        sql`update webhook_deliveries set next_attempt_at = now() where status = 'pending'`,
      );
      await flush();
    }
    expect((await b.deliveries('?status=failed'))[0].attempts).toBe(MAX_ATTEMPTS);
    expect(received).toHaveLength(MAX_ATTEMPTS);

    answer = 200;
    const resent = await admin.post(`/boards/${b.key}/deliveries/${first.id}/resend`);
    expect(resent.body.eventId).toBe(first.eventId);
    await flush();
    const detail = (await admin.get(`/boards/${b.key}/deliveries/${resent.body.id}`)).body;
    expect(detail).toMatchObject({ status: 'delivered', responseBody: 'answer' });
    expect(detail.payload.type).toBe('task.created');
  });

  it('never sends the same delivery twice from concurrent workers', async () => {
    const b = await setup([{ event: 'task.created' }]);
    await Promise.all(Array.from({ length: 25 }, () => b.task()));
    await Promise.all([flush(), flush(), flush()]);
    expect(received).toHaveLength(25);
    expect(new Set(received.map((r) => r.headers['x-ashlar-delivery'])).size).toBe(25);
  });

  it('does not follow redirects', async () => {
    const b = await setup([{ event: 'task.created' }]);
    answer = 302;
    await b.task();
    await flush();
    expect(received).toHaveLength(1);
    expect((await b.deliveries())[0].error).toBe('Redirects are not followed');
  });

  it('sends a test even when inactive, but no real events', async () => {
    const b = await setup([{ event: 'task.created' }]);
    await admin.patch(`/boards/${b.key}/webhooks/${b.id}`, { active: false });
    await b.task();
    expect((await admin.post(`/boards/${b.key}/webhooks/${b.id}/test`)).status).toBe(201);
    await flush();
    expect(received.map((r) => JSON.parse(r.body).type)).toEqual(['webhook.test']);
  });

  it('validates targets and rules, and hides the secret', async () => {
    const b = await setup([]);
    const other = await setup([]);
    const path = `/boards/${b.key}/webhooks`;
    const bad = await admin.post(path, { name: 'x', url: 'http://169.254.169.254/', rules: [] });
    expect(bad.body.code).toBe('url_not_allowed');
    const foreign = [{ event: 'task.status_changed', toStatusId: other.status('En curso') }];
    expect((await admin.patch(`${path}/${b.id}`, { rules: foreign })).body.code).toBe(
      'unknown_status',
    );
    const pointless = [{ event: 'task.created', toStatusId: b.status('En curso') }];
    expect((await admin.patch(`${path}/${b.id}`, { rules: pointless })).status).toBe(400);
    expect((await admin.get(`/boards/${b.key}/deliveries/${b.id}`)).status).toBe(404);
    const chosen = await admin.post(path, {
      name: 'x',
      url,
      rules: [],
      secret: 'my-shared-secret-1',
    });
    expect(chosen.body.secret).toBe('my-shared-secret-1');
    expect(JSON.stringify((await admin.get(path)).body)).not.toContain('secret');
    const stored = await db.execute(sql`select secret from webhooks`);
    expect(JSON.stringify(stored.rows)).not.toContain('my-shared-secret-1');
    expect((await admin.get('/webhook-config')).body.n8nUrl).toBe('http://n8n:5678');
  });
});

it('matches allowed hosts exactly', () => {
  const allowed = ['n8n:5678', 'hooks.example.com'];
  expect(isAllowed('http://n8n:5678/webhook/x', allowed)).toBe(true);
  expect(isAllowed('https://hooks.example.com/x', allowed)).toBe(true);
  for (const target of [
    'http://n8n/x',
    'http://hooks.example.com:8080/x',
    'https://hooks.example.com.evil.com/',
    'http://user:pass@n8n:5678/',
    'ftp://n8n:5678/',
  ]) {
    expect(isAllowed(target, allowed), target).toBe(false);
  }
});

it('spaces retries exponentially up to a limit', () => {
  const waits = Array.from({ length: 7 }, (_, i) => retryDelay(i + 1, 0) / 60_000);
  expect(waits).toEqual([0.5, 2, 8, 32, 128, 240, 240]);
});
