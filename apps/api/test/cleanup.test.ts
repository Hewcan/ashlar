import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { announceCleanups } from '../src/services/cleanup.ts';
import { client, setupApp } from './helpers.ts';

const { admin, agents, db } = await setupApp({ N8N_URL: 'http://n8n:5678' });

let count = 0;
async function setup(extra: object = {}) {
  const key = `C${++count}`;
  await admin.post('/boards', { key, name: key, repoPath: '/srv/c', timezone: 'UTC', ...extra });
  const finished = async (branch: string, mergeStatus = 'unknown', days = 20) => {
    const task = (await admin.post('/tasks', { board: key, title: branch, status: 'Finalizado' }))
      .body;
    await admin.put(`/tasks/${task.key}/branch`, { branch, mergeStatus });
    await db.execute(
      sql`update tasks set done_at = now() - make_interval(days => ${days}) where id = ${task.id}`,
    );
    return task.key as string;
  };
  const due = async () => (await admin.get(`/cleanup/due?board=${key}`)).body;
  const actions = async () =>
    Object.fromEntries(
      (await due()).map((i: { branch: string; action: string }) => [i.branch, i.action]),
    );
  return { key, finished, due, actions };
}

describe('branch cleanup', () => {
  it('only proposes deleting merged branches by default', async () => {
    const b = await setup();
    await b.finished('merged', 'merged');
    await b.finished('unmerged', 'unmerged');
    await b.finished('unknown');
    await b.finished('recent', 'merged', 13);
    await b.finished('main', 'merged');
    await b.finished('shared', 'merged');
    const other = (await admin.post('/tasks', { board: b.key, title: 'x', status: 'En curso' }))
      .body;
    await admin.put(`/tasks/${other.key}/branch`, { branch: 'shared' });
    expect(await b.actions()).toEqual({
      merged: 'delete',
      unmerged: 'report_only',
      unknown: 'verify',
      main: 'report_only',
      shared: 'report_only',
    });
    expect((await b.due())[0]).toMatchObject({ repoPath: '/srv/c', defaultBranch: 'main' });
  });

  it('ignores the tasks in the trash', async () => {
    const b = await setup();
    await admin.delete(`/tasks/${await b.finished('deleted', 'merged')}`);
    await b.finished('shared', 'merged');
    const other = (await admin.post('/tasks', { board: b.key, title: 'x', status: 'En curso' }))
      .body;
    await admin.put(`/tasks/${other.key}/branch`, { branch: 'shared' });
    await admin.delete(`/tasks/${other.key}`);
    expect(await b.actions()).toEqual({ shared: 'delete' });
  });

  it('deletes unmerged branches only with the explicit option', async () => {
    const b = await setup({ cleanupDeleteUnmerged: true, cleanupAfterDays: 5 });
    await b.finished('unmerged', 'unmerged', 6);
    await b.finished('main', 'merged', 6);
    expect(await b.actions()).toEqual({ unmerged: 'delete', main: 'report_only' });
    await admin.patch(`/boards/${b.key}`, { cleanupEnabled: false });
    expect(await b.due()).toEqual([]);
  });

  it('never deletes the default branch or an invalid name saved before the validation', async () => {
    const b = await setup({ cleanupDeleteUnmerged: true });
    const expected = {
      main: 'default_branch',
      'heads/main': 'default_branch',
      'refs/heads/main': 'default_branch',
      'refs/heads/x': 'invalid_branch',
      '--all': 'invalid_branch',
    };
    for (const name of Object.keys(expected)) {
      const number = Number((await b.finished('x', 'merged')).split('-')[1]);
      await db.execute(sql`update tasks set branch = ${name} where number = ${number}
        and board_id = (select id from boards where key = ${b.key})`);
    }
    for (const defaultBranch of ['main', 'refs/heads/main']) {
      await db.execute(
        sql`update boards set default_branch = ${defaultBranch} where key = ${b.key}`,
      );
      const items: { branch: string; action: string; reason: string }[] = await b.due();
      expect(Object.fromEntries(items.map((i) => [i.branch, i.reason]))).toEqual(expected);
      expect(items.every((i) => i.action === 'report_only')).toBe(true);
    }
  });

  it('records results and keeps what is not finished', async () => {
    const b = await setup();
    const first = await b.finished('a', 'merged');
    const second = await b.finished('b');
    const report = (key: string, body: object) => admin.post(`/tasks/${key}/cleanup-result`, body);
    expect(
      (await report(first, { branch: 'z', local: 'deleted', remote: 'deleted' })).body.code,
    ).toBe('branch_changed');
    await report(first, { branch: 'a', local: 'deleted', remote: 'not_found' });
    const reason = 'Tiene commits sin fusionar';
    await report(second, {
      branch: 'b',
      local: 'skipped',
      remote: 'skipped',
      reason,
      mergeStatus: 'unmerged',
    });
    expect(await b.actions()).toEqual({ b: 'report_only' });
    const results = (await admin.get(`/cleanup/results?board=${b.key}`)).body;
    expect(results[0]).toMatchObject({ task: second, reason, local: 'skipped' });
    expect((await admin.get(`/tasks/${first}/activity`)).body[0].action).toBe('branch_cleaned');
  });

  it('announces once a day, after the configured time', async () => {
    const b = await setup();
    const rules = [{ event: 'task.cleanup_due' }];
    await admin.post(`/boards/${b.key}/webhooks`, { name: 'n8n', url: 'http://n8n:5678/x', rules });
    await b.finished('a', 'merged');
    const day = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const deliveries = async () => (await admin.get(`/boards/${b.key}/deliveries`)).body;
    await announceCleanups(db, new Date(`${day}T02:59:00Z`));
    // Today's check may already have happened, depending on the time these tests run.
    const before = (await deliveries()).length;
    await Promise.all([1, 2, 3].map(() => announceCleanups(db, new Date(`${day}T03:00:00Z`))));
    await announceCleanups(db, new Date(`${day}T15:00:00Z`));
    const list = await deliveries();
    expect(list).toHaveLength(before + 1);
    const detail = (await admin.get(`/boards/${b.key}/deliveries/${list[0].id}`)).body;
    expect(detail.payload.cleanup.items).toHaveLength(1);
  });

  it('respects the boards of an API key', async () => {
    const b = await setup();
    const task = await b.finished('a', 'merged');
    const other = await setup();
    const { secret } = (
      await admin.post('/api-keys', { name: 'c', boards: [{ board: other.key, scope: 'write' }] })
    ).body;
    const key = client(agents, { authorization: `Bearer ${secret}` });
    expect((await key.get('/cleanup/due')).body).toEqual([]);
    const body = { branch: 'a', local: 'deleted', remote: 'deleted' };
    expect((await key.post(`/tasks/${task}/cleanup-result`, body)).status).toBe(404);
  });
});
