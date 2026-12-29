import { describe, expect, it } from 'vitest';
import { branchName } from '../src/lib/branch.ts';
import { setupApp } from './helpers.ts';

const { admin } = await setupApp();
await admin.post('/boards', { key: 'WEB', name: 'Web' });
await admin.post('/boards', { key: 'OPS', name: 'Ops' });

const create = async (title: string, extra: object = {}) =>
  (await admin.post('/tasks', { board: 'WEB', title, ...extra })).body;
const order = async () =>
  (await admin.get('/tasks?board=WEB&label=order')).body.items.map(
    (t: { title: string }) => t.title,
  );

describe('tasks', () => {
  it('numbers tasks per board, also under concurrency', async () => {
    const created = await Promise.all(
      Array.from({ length: 10 }, (_, i) => admin.post('/tasks', { board: 'OPS', title: `t${i}` })),
    );
    expect(created.every((response) => response.status === 201)).toBe(true);
    const keys = created.map((response) => response.body.key).sort();
    expect(new Set(keys).size).toBe(10);
    expect(keys).toContain('OPS-10');
  });

  it('updates fields and writes readable history', async () => {
    const task = await create('Login', { labels: ['API'] });
    const updated = await admin.patch(`/tasks/${task.key}`, {
      version: task.version,
      title: 'Iniciar sesión',
      assignee: 'hermes',
      labels: ['api', 'Seguridad'],
      status: 'en curso',
    });
    expect(updated.body).toMatchObject({
      title: 'Iniciar sesión',
      assignee: { type: 'agent', slug: 'hermes' },
      status: { name: 'En curso' },
      suggestedBranch: `task/${task.key}-iniciar-sesion`,
    });
    expect(updated.body.labels.map((l: { name: string }) => l.name)).toEqual(['API', 'Seguridad']);
    expect(updated.body.startedAt).not.toBeNull();
    const history = (await admin.get(`/tasks/${task.key}/activity`)).body;
    expect(history.map((entry: { action: string }) => entry.action)).toEqual([
      'updated',
      'created',
    ]);
    expect(history[0].actor).toEqual({ type: 'user', name: 'admin' });
    expect(history[0].changes).toContainEqual({
      field: 'assignee',
      from: null,
      to: 'Hermes Agent',
    });
  });

  it('detects concurrent edits and ignores empty ones', async () => {
    const task = await create('Conflicto');
    const same = await admin.patch(`/tasks/${task.key}`, { title: 'Conflicto' });
    expect(same.body.version).toBe(task.version);
    await admin.patch(`/tasks/${task.key}`, { priority: 'high' });
    const stale = await admin.patch(`/tasks/${task.key}`, { title: 'x', version: task.version });
    expect(stale.body.code).toBe('version_conflict');
  });

  it('forgets the merge state when the branch changes', async () => {
    const task = await create('Rama');
    await admin.patch(`/tasks/${task.key}`, { branch: 'a', mergeStatus: 'merged' });
    expect((await admin.patch(`/tasks/${task.key}`, { branch: 'b' })).body.mergeStatus).toBe(
      'unknown',
    );
  });

  it('only accepts short and valid branch names', async () => {
    const task = await create('Nombre de rama');
    const invalid = ['refs/heads/main', 'refs/x', '--all', '-d', 'a b', 'a..b', 'a:b', '*', 'HEAD'];
    invalid.push('@', '.a', 'a/.b', 'a.lock', 'a.lock/b', 'a/', '/a', 'a//b', 'a@{1}');
    for (const branch of invalid) {
      expect((await admin.patch(`/tasks/${task.key}`, { branch })).status, branch).toBe(400);
      expect((await admin.put(`/tasks/${task.key}/branch`, { branch })).status, branch).toBe(400);
    }
    for (const branch of ['main', 'feat/a_b-1.2', 'dependabot/npm/@types/node-1', 'año', null]) {
      expect((await admin.put(`/tasks/${task.key}/branch`, { branch })).body.branch).toBe(branch);
    }
  });

  it('clears the completion date when reopened', async () => {
    const task = await create('Reabrir', { status: 'Finalizado' });
    expect(task.doneAt).not.toBeNull();
    const reopened = await admin.post(`/tasks/${task.key}/move`, { status: 'Por hacer' });
    expect(reopened.body.doneAt).toBeNull();
  });

  it('places tasks before, after and at the end', async () => {
    const [a, b, c] = [
      await create('a', { labels: ['order'] }),
      await create('b', { labels: ['order'] }),
      await create('c', { labels: ['order'] }),
    ];
    await admin.post(`/tasks/${c.key}/move`, { before: a.key });
    expect(await order()).toEqual(['c', 'a', 'b']);
    await admin.post(`/tasks/${c.key}/move`, { after: a.key });
    expect(await order()).toEqual(['a', 'c', 'b']);
    await admin.post(`/tasks/${a.key}/move`, {});
    expect(await order()).toEqual(['c', 'b', 'a']);
    // Dropping on the same spot must keep the order.
    await admin.post(`/tasks/${b.key}/move`, { after: c.key });
    expect(await order()).toEqual(['c', 'b', 'a']);
    expect((await admin.post(`/tasks/${a.key}/move`, { after: a.key })).body.code).toBe(
      'unknown_task',
    );
    expect((await admin.post(`/tasks/${a.key}/move`, { after: 'OPS-1' })).body.code).toBe(
      'unknown_task',
    );
  });

  it('keeps every position unique when many moves collide', async () => {
    const list = await Promise.all(Array.from({ length: 6 }, (_, i) => create(`m${i}`)));
    const moves = await Promise.all(
      list.slice(1).map((t) => admin.post(`/tasks/${t.key}/move`, { after: list[0].key })),
    );
    expect(moves.map((move) => move.status)).toEqual([200, 200, 200, 200, 200]);
  });

  it('filters, searches and paginates', async () => {
    await create('Informe 100% listo', { priority: 'urgent', assignee: 'user' });
    const find = async (query: string) => (await admin.get(`/tasks?${query}`)).body;
    expect((await find('q=100%25')).total).toBe(1);
    expect((await find('priority=urgent&assignee=user&board=WEB')).total).toBe(1);
    expect((await find('board=OPS&category=backlog,todo')).total).toBe(10);
    expect((await find('q=OPS-1')).items.map((t: { board: string }) => t.board)).toContain('OPS');
    const first = await find('board=OPS&sort=key&limit=4');
    expect(first.items[0].key).toBe('OPS-1');
    const second = await find(`board=OPS&sort=key&limit=4&cursor=${first.nextCursor}`);
    expect(second.items[0].key).toBe('OPS-5');
    const last = await find(`board=OPS&sort=key&limit=4&cursor=${second.nextCursor}`);
    expect(last.nextCursor).toBeNull();
    expect((await admin.get('/tasks?priority=huge')).status).toBe(400);
  });

  it('explains unknown references', async () => {
    const bad = await admin.post('/tasks', { board: 'WEB', title: 'x', status: 'Nada' });
    expect(bad.body).toMatchObject({ code: 'unknown_status' });
    expect(bad.body.detail).toContain('Por hacer');
    expect((await admin.get('/tasks/WEB-999')).status).toBe(404);
  });

  it('manages comments', async () => {
    const task = await create('Comentarios');
    const comment = (await admin.post(`/tasks/${task.key}/comments`, { body: '**hola**' })).body;
    await admin.patch(`/tasks/${task.key}/comments/${comment.id}`, { body: 'adiós' });
    const [saved] = (await admin.get(`/tasks/${task.key}/comments`)).body;
    expect(saved).toMatchObject({ body: 'adiós', author: { type: 'user' } });
    expect((await admin.get(`/tasks/${task.key}`)).body.commentCount).toBe(1);
    await admin.delete(`/tasks/${task.key}/comments/${comment.id}`);
    expect((await admin.get(`/tasks/${task.key}/comments`)).body).toEqual([]);
  });

  it('deletes tasks without reusing numbers', async () => {
    const task = await create('Borrar');
    await admin.delete(`/tasks/${task.key}`);
    expect((await admin.get(`/tasks/${task.key}`)).status).toBe(404);
    expect((await create('Siguiente')).key).not.toBe(task.key);
  });

  it('restores deleted tasks with their comments, labels and history', async () => {
    await admin.post('/boards', { key: 'BIN', name: 'BIN' });
    const input = { board: 'BIN', title: 'Papelera', status: 'En curso', labels: ['IA'] };
    const task = (await admin.post('/tasks', input)).body;
    const path = `/tasks/${task.key}`;
    const listed = async (query = '') =>
      (await admin.get(`/tasks?board=BIN${query}`)).body.items.map((t: { key: string }) => t.key);
    const counts = async () => [
      (await admin.get('/boards/BIN')).body.openTasks,
      (await admin.get('/boards/BIN/sprints/active')).body.total,
    ];
    await admin.post(`${path}/comments`, { body: 'hola' });
    expect((await admin.post(`${path}/restore`)).status).toBe(404);

    expect((await admin.delete(path)).status).toBe(200);
    expect((await admin.delete(path)).status).toBe(404);
    expect((await admin.patch(path, { title: 'x' })).status).toBe(404);
    expect((await admin.get(`${path}/comments`)).status).toBe(404);
    expect(await listed()).toEqual([]);
    expect(await listed('&deleted=true')).toEqual([task.key]);
    expect(await counts()).toEqual([0, 0]);

    expect((await admin.post(`${path}/restore`)).body).toMatchObject({
      key: task.key,
      status: { name: 'En curso' },
      labels: [{ name: 'IA' }],
      commentCount: 1,
      sprint: { status: 'active' },
    });
    expect(await listed()).toEqual([task.key]);
    expect(await listed('&deleted=true')).toEqual([]);
    expect(await counts()).toEqual([1, 1]);
    const history = (await admin.get(`${path}/activity`)).body;
    expect(history.map((entry: { action: string }) => entry.action)).toEqual([
      'restored',
      'deleted',
      'commented',
      'created',
    ]);
  });
});

it('builds valid branch names', () => {
  const task = { board: 'WEB', number: 12, title: '¡Añadir   búsqueda / filtros!' };
  expect(branchName('task/{key}-{slug}', task)).toBe('task/WEB-12-anadir-busqueda-filtros');
  expect(branchName('task/{key}-{slug}', { ...task, title: '???' })).toBe('task/WEB-12');
});
