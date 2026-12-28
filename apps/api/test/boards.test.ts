import { describe, expect, it } from 'vitest';
import { setupApp } from './helpers.ts';

const { admin } = await setupApp();
const web = (await admin.post('/boards', { key: 'WEB', name: 'Web', agent: 'claude-code' })).body;
const status = (name: string) => web.statuses.find((s: { name: string }) => s.name === name);

describe('boards', () => {
  it('creates a board with defaults', () => {
    expect(web).toMatchObject({ key: 'WEB', timezone: 'Atlantic/Canary', defaultBranch: 'main' });
    expect(web.agent.slug).toBe('claude-code');
    expect(web.statuses.map((s: { name: string }) => s.name)).toEqual([
      'Backlog',
      'Bloqueado',
      'Por hacer',
      'En curso',
      'Por revisar',
      'Finalizado',
    ]);
  });

  it('rejects bad input', async () => {
    expect((await admin.post('/boards', { key: 'WEB', name: 'x' })).body.code).toBe(
      'board_key_taken',
    );
    expect((await admin.post('/boards', { key: 'web', name: 'x' })).status).toBe(400);
    const invalid = [
      { timezone: 'Mars/Base' },
      { defaultBranch: 'a..b' },
      { defaultBranch: 'refs/heads/main' },
      { branchTemplate: 'fixed' },
    ];
    for (const patch of invalid) expect((await admin.patch('/boards/WEB', patch)).status).toBe(400);
    expect((await admin.patch('/boards/WEB', { agent: 'nobody' })).body.code).toBe('unknown_agent');
    expect((await admin.get('/boards/NOPE')).status).toBe(404);
  });

  it('only deletes archived boards', async () => {
    await admin.post('/boards', { key: 'TMP', name: 'Temporal' });
    await admin.post('/tasks', { board: 'TMP', title: 'x' });
    expect((await admin.delete('/boards/TMP')).body.code).toBe('board_not_archived');
    await admin.patch('/boards/TMP', { archived: true });
    expect((await admin.post('/tasks', { board: 'TMP', title: 'y' })).body.code).toBe(
      'board_archived',
    );
    expect((await admin.delete('/boards/TMP')).status).toBe(200);
    expect((await admin.get('/boards/TMP')).status).toBe(404);
  });
});

describe('statuses', () => {
  it('creates, renames and reorders', async () => {
    const input = { name: 'Bloqueada', category: 'in_progress', color: '#123456' };
    const created = (await admin.post('/boards/WEB/statuses', input)).body;
    expect(
      (await admin.post('/boards/WEB/statuses', { ...input, name: 'BLOQUEADA' })).body.code,
    ).toBe('name_taken');
    await admin.patch(`/boards/WEB/statuses/${created.id}`, { name: 'En espera' });
    const ids = [...web.statuses.map((s: { id: string }) => s.id)];
    ids.splice(3, 0, created.id);
    const ordered = (await admin.put('/boards/WEB/statuses/order', { ids })).body;
    expect(ordered[3].name).toBe('En espera');
    expect((await admin.put('/boards/WEB/statuses/order', { ids: ids.slice(1) })).status).toBe(400);
  });

  it('forces tasks to move before deleting their status', async () => {
    const task = (await admin.post('/tasks', { board: 'WEB', title: 'x', status: 'En espera' }))
      .body;
    const path = `/boards/WEB/statuses/${task.status.id}/delete`;
    expect((await admin.post(path, {})).body.code).toBe('status_has_tasks');
    expect((await admin.post(path, { moveTo: status('Finalizado').id })).status).toBe(200);
    const moved = (await admin.get(`/tasks/${task.key}`)).body;
    expect(moved.status.name).toBe('Finalizado');
    expect(moved.doneAt).not.toBeNull();
  });

  it('keeps one status per required category', async () => {
    const path = `/boards/WEB/statuses/${status('Finalizado').id}`;
    expect((await admin.post(`${path}/delete`, {})).body.code).toBe('last_status_of_category');
    expect((await admin.patch(path, { category: 'review' })).body.code).toBe(
      'last_status_of_category',
    );
  });
});
