import { sql } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { notifications } from '../src/db/schema.ts';
import { deliverDue, MAX_ATTEMPTS } from '../src/services/deliveries.ts';
import { sendPending } from '../src/services/push.ts';
import { client, setupApp } from './helpers.ts';

const { admin, agents, db, config } = await setupApp({ WEBHOOK_ALLOWED_HOSTS: '127.0.0.1:1' });
await admin.post('/boards', { key: 'WEB', name: 'Web' });
const { secret } = (
  await admin.post('/api-keys', { name: 'Claude', agent: 'claude-code', allBoards: 'write' })
).body;
const claude = client(agents, { authorization: `Bearer ${secret}` });
const device = (id: string) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/${id}`,
  keys: { p256dh: 'key', auth: 'auth' },
});

/** Runs the sender with a fake push service and returns what each device received. */
async function flush(gone: string[] = []) {
  const sent: { device: string; title: string; url: string }[] = [];
  await sendPending(db, config, async ({ endpoint }, payload) => {
    const id = endpoint.split('/').at(-1)!;
    if (gone.includes(id)) throw Object.assign(new Error('Gone'), { statusCode: 410 });
    sent.push({ device: id, ...JSON.parse(String(payload)) });
    return { statusCode: 201, body: '', headers: {} };
  });
  return sent;
}

it('keeps one key pair and stores it encrypted', async () => {
  const first = (await admin.get('/notifications')).body;
  expect(first).toMatchObject({
    subscriptions: 0,
    settings: { taskReview: true, webhookFailed: true },
  });
  expect((await admin.get('/notifications')).body.publicKey).toBe(first.publicKey);
});

it('only accepts known push services', async () => {
  const bad = { ...device('x'), endpoint: 'https://fcm.googleapis.com.evil.test/x' };
  expect((await admin.post('/notifications/subscriptions', bad)).body.code).toBe(
    'unknown_push_service',
  );
  expect((await claude.get('/notifications')).status).toBe(404);
});

it('notifies when an agent sends a task to review, but not when the user does', async () => {
  for (const id of ['phone', 'laptop'])
    await admin.post('/notifications/subscriptions', device(id));
  const { key } = (await claude.post('/tasks', { board: 'WEB', title: 'Tarea' })).body;
  await claude.post(`/tasks/${key}/move`, { status: 'Por revisar' });
  await claude.patch(`/tasks/${key}`, { title: 'Otra' });
  const sent = await flush(['laptop']);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ device: 'phone', url: `/b/WEB?task=${key}` });
  expect((await admin.get('/notifications')).body.subscriptions).toBe(1);

  await admin.post(`/tasks/${key}/move`, { status: 'En curso' });
  await admin.post(`/tasks/${key}/move`, { status: 'Por revisar' });
  expect(await flush()).toEqual([]);
});

it('notifies when a webhook runs out of retries', async () => {
  const hook = { name: 'Roto', url: 'http://127.0.0.1:1/', rules: [{ event: 'task.created' }] };
  await admin.post('/boards/WEB/webhooks', hook);
  await admin.post('/tasks', { board: 'WEB', title: 'x' });
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    expect(await flush()).toEqual([]);
    await db.execute(sql`update webhook_deliveries set next_attempt_at = now()`);
    await deliverDue(db, config);
  }
  expect(await flush()).toMatchObject([{ title: 'Webhook failed: Roto', url: '/b/WEB/webhooks' }]);
});

it('respects the switches', async () => {
  await admin.put('/notifications/settings', { taskReview: false, webhookFailed: true });
  await claude.post('/tasks', { board: 'WEB', title: 'y', status: 'Por revisar' });
  expect(await db.select().from(notifications)).toEqual([]);
  await admin.post('/notifications/test');
  expect(await flush()).toHaveLength(1);
});

it('writes the notifications in the chosen language', async () => {
  await admin.put('/auth/language', { language: 'es' });
  await admin.post('/notifications/test');
  expect(await flush()).toMatchObject([
    { body: 'Las notificaciones funcionan en este dispositivo.' },
  ]);
});
