import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { sprints } from '../src/db/schema.ts';
import { sprintWindow } from '../src/lib/sprint-window.ts';
import { rollOverDueSprints } from '../src/services/sprints.ts';
import { setupApp } from './helpers.ts';

const { admin, db } = await setupApp({ N8N_URL: 'http://n8n:5678' });
const DAY = 86_400_000;

let count = 0;
async function setup(extra: object = {}) {
  const key = `S${++count}`;
  const board = (await admin.post('/boards', { key, name: key, ...extra })).body;
  const list = async () => (await admin.get(`/boards/${key}/sprints`)).body;
  const create = async (input: object = {}) =>
    (await admin.post('/tasks', { board: key, title: 't', ...input })).body;
  const get = async (task: { key: string }) => (await admin.get(`/tasks/${task.key}`)).body;
  return { key, id: board.id as string, list, create, get };
}

describe('sprint calendar', () => {
  const canary = { timezone: 'Atlantic/Canary', sprintStartDay: 1, sprintStartTime: '00:00' };
  const at = (iso: string, schedule = canary) => {
    const window = sprintWindow(schedule, new Date(iso));
    return [window.name, window.startsAt.toISOString(), window.endsAt.toISOString()];
  };

  it('starts on Monday at local midnight', () => {
    expect(at('2026-12-24T21:00:00Z')).toEqual([
      'Sprint 2026-W52',
      '2026-12-21T00:00:00.000Z',
      '2026-12-28T00:00:00.000Z',
    ]);
  });

  it('handles week 53 and the change of year', () => {
    expect(at('2026-12-28T00:00:00Z')[0]).toBe('Sprint 2026-W53');
    expect(at('2027-01-03T23:59:59Z')[0]).toBe('Sprint 2026-W53');
    expect(at('2027-01-04T00:00:00Z')[0]).toBe('Sprint 2027-W01');
  });

  it('follows daylight saving time', () => {
    // Clocks change on 29 March 2026: that week has one hour less.
    expect(at('2026-03-25T12:00:00Z').slice(1)).toEqual([
      '2026-03-23T00:00:00.000Z',
      '2026-03-29T23:00:00.000Z',
    ]);
  });

  it('accepts another day, time and zone', () => {
    const schedule = { timezone: 'Europe/Madrid', sprintStartDay: 3, sprintStartTime: '09:30' };
    expect(at('2026-12-23T08:29:00Z', schedule)[1]).toBe('2026-12-16T08:30:00.000Z');
    expect(at('2026-12-23T08:30:00Z', schedule)[1]).toBe('2026-12-23T08:30:00.000Z');
  });
});

describe('sprint membership', () => {
  it('has an active and a planned sprint from the start', async () => {
    const b = await setup();
    expect((await b.list()).map((s: { status: string }) => s.status)).toEqual([
      'active',
      'planned',
    ]);
  });

  it('keeps the status and the sprint consistent', async () => {
    const b = await setup();
    const task = await b.create();
    expect(task).toMatchObject({ sprint: null, status: { category: 'backlog' } });
    const move = async (body: object) => (await admin.post(`/tasks/${task.key}/move`, body)).body;
    expect(await move({ status: 'En curso' })).toMatchObject({ sprint: { status: 'active' } });
    expect(await move({ sprint: null })).toMatchObject({
      sprint: null,
      status: { name: 'Backlog' },
    });
    expect(await move({ sprint: 'next' })).toMatchObject({
      sprint: { status: 'planned' },
      status: { name: 'Por hacer' },
    });
    // Already in an open sprint: changing the status must not move it to another one.
    expect(await move({ status: 'En curso' })).toMatchObject({ sprint: { status: 'planned' } });
    expect(await move({ status: 'Backlog' })).toMatchObject({ sprint: null });
    expect((await b.create({ sprint: 'active' })).status.name).toBe('Por hacer');
    expect((await b.create({ status: 'En curso' })).sprint.status).toBe('active');
    const filtered = await admin.get(`/tasks?board=${b.key}&sprint=active`);
    expect(filtered.body.total).toBe(2);
    expect((await admin.get(`/tasks?board=${b.key}&sprint=none`)).body.total).toBe(1);
  });

  it('keeps blocked tasks in their sprint', async () => {
    const b = await setup();
    const task = await b.create({ sprint: 'next' });
    const moved = await admin.post(`/tasks/${task.key}/move`, { status: 'Bloqueado' });
    expect(moved.body).toMatchObject({
      sprint: { status: 'planned' },
      status: { category: 'blocked' },
    });
    expect((await b.create({ status: 'Bloqueado' })).sprint.status).toBe('active');
  });

  it('can be switched off and on again', async () => {
    const b = await setup();
    const task = await b.create({ status: 'Por hacer' });
    await admin.patch(`/boards/${b.key}`, { sprintsEnabled: false });
    expect((await b.list()).map((s: { status: string }) => s.status)).toEqual(['closed']);
    const free = await b.create({ status: 'En curso' });
    expect(free.sprint).toBeNull();
    expect((await admin.post(`/tasks/${free.key}/move`, { sprint: 'active' })).body.code).toBe(
      'sprints_disabled',
    );
    await admin.patch(`/boards/${b.key}`, { sprintsEnabled: true });
    expect((await b.list()).map((s: { status: string }) => s.status)).toEqual([
      'active',
      'planned',
    ]);
    expect((await b.get(free)).sprint.status).toBe('active');
    expect((await b.get(task)).sprint.status).toBe('active');
  });

  it.each(['next_sprint', 'backlog'])(
    'frees unfinished tasks when switched on in another week (%s)',
    async (sprintCarryover) => {
      const b = await setup({ sprintCarryover });
      const [first] = await b.list();
      const pending = await b.create({ status: 'En curso' });
      const done = await b.create({ status: 'Finalizado' });
      const shelved = await b.create({ status: 'Por hacer' });
      await admin.patch(`/boards/${b.key}`, { sprintsEnabled: false });
      await admin.post(`/tasks/${shelved.key}/move`, { status: 'Backlog' });
      // Same as waiting a week before switching them on.
      const weekBefore = (iso: string) => new Date(+new Date(iso) - 7 * DAY);
      await db
        .update(sprints)
        .set({
          name: 'Old',
          startsAt: weekBefore(first.startsAt),
          endsAt: weekBefore(first.endsAt),
        })
        .where(eq(sprints.id, first.id));
      await admin.patch(`/boards/${b.key}`, { sprintsEnabled: true });

      const [active] = await b.list();
      expect(active.id).not.toBe(first.id);
      const toBacklog = sprintCarryover === 'backlog';
      expect(await b.get(pending)).toMatchObject(
        toBacklog
          ? { sprint: null, status: { name: 'Backlog' } }
          : { sprint: { id: active.id }, status: { name: 'En curso' } },
      );
      const history = (await admin.get(`/tasks/${pending.key}/activity`)).body;
      expect(history[0].changes).toContainEqual({
        field: 'sprint',
        from: 'Old',
        to: toBacklog ? null : active.name,
      });
      expect((await b.get(done)).sprint.id).toBe(first.id);
      expect(await b.get(shelved)).toMatchObject({ sprint: null, status: { name: 'Backlog' } });
    },
  );

  it('applies schedule changes to the open sprints', async () => {
    const b = await setup();
    await admin.patch(`/boards/${b.key}`, { sprintStartTime: '06:00', timezone: 'UTC' });
    const [active, planned] = await b.list();
    expect(active.endsAt).toContain('T06:00');
    expect(planned.startsAt).toBe(active.endsAt);
  });
});

describe('weekly rollover', () => {
  it('closes, carries over and starts exactly once, even with concurrent workers', async () => {
    const b = await setup();
    const hook = { name: 'n8n', url: 'http://n8n:5678/x' };
    const rules = [{ event: 'sprint.closed' }, { event: 'sprint.started' }];
    await admin.post(`/boards/${b.key}/webhooks`, { ...hook, rules });
    const [first, second] = await b.list();
    const done = await b.create({ status: 'Finalizado', estimate: 3 });
    const pending = await b.create({ status: 'En curso', estimate: 5 });
    const planned = await b.create({ sprint: 'next' });

    const later = new Date(+new Date(first.endsAt) + 1000);
    await Promise.all([1, 2, 3].map(() => rollOverDueSprints(db, later)));
    await rollOverDueSprints(db, later);

    const list = await b.list();
    expect(list.map((s: { name: string; status: string }) => [s.name, s.status])).toEqual([
      [second.name, 'active'],
      [expect.any(String), 'planned'],
      [first.name, 'closed'],
    ]);
    expect((await b.get(done)).sprint.name).toBe(first.name);
    expect(await b.get(pending)).toMatchObject({
      sprint: { name: second.name },
      status: { name: 'En curso' },
      updatedAt: pending.updatedAt,
    });
    expect((await b.get(planned)).sprint).toMatchObject({ name: second.name, status: 'active' });

    const summary = (await admin.get(`/boards/${b.key}/sprints/${first.id}`)).body;
    expect(summary).toMatchObject({ total: 2, completed: 1, totalPoints: 8, completedPoints: 3 });
    const deliveries = (await admin.get(`/boards/${b.key}/deliveries`)).body;
    expect(deliveries.map((d: { event: string }) => d.event)).toEqual([
      'sprint.started',
      'sprint.closed',
    ]);
    const closed = (await admin.get(`/boards/${b.key}/deliveries/${deliveries[1].id}`)).body
      .payload;
    expect(closed.summary.unfinished.map((t: { key: string }) => t.key)).toEqual([pending.key]);
    const history = (await admin.get(`/tasks/${pending.key}/activity`)).body;
    expect(history[0]).toMatchObject({ actor: { type: 'system' }, changes: [{ field: 'sprint' }] });
  });

  it('jumps to the current week after a long downtime', async () => {
    const b = await setup();
    const [first] = await b.list();
    const planned = await b.create({ sprint: 'next' });
    const later = new Date(+new Date(first.endsAt) + 24 * DAY);
    await rollOverDueSprints(db, later);
    const list = await b.list();
    expect(list).toHaveLength(3);
    expect(+new Date(list[0].startsAt)).toBeLessThanOrEqual(+later);
    expect(+new Date(list[0].endsAt)).toBeGreaterThan(+later);
    expect((await b.get(planned)).sprint.id).toBe(list[0].id);
  });

  it('can send unfinished tasks to the backlog', async () => {
    const b = await setup({ sprintCarryover: 'backlog' });
    const [first] = await b.list();
    const pending = await b.create({ status: 'Por revisar' });
    await rollOverDueSprints(db, new Date(first.endsAt));
    expect(await b.get(pending)).toMatchObject({ sprint: null, status: { name: 'Backlog' } });
  });

  it('records and announces every change of sprint made by the system', async () => {
    const b = await setup();
    const rules = [{ event: 'task.updated' }];
    await admin.post(`/boards/${b.key}/webhooks`, { name: 'n8n', url: 'http://n8n:5678/x', rules });
    const [first, second] = await b.list();
    const task = await b.create({ sprint: 'next' });
    let version = task.version;
    const expectChange = async (from: string | null, to: string | null) => {
      const now = await b.get(task);
      expect(now).toMatchObject({ version: ++version, updatedAt: task.updatedAt });
      expect(now.sprint?.name ?? null).toBe(to);
      const changes = [{ field: 'sprint', from, to }];
      const [entry] = (await admin.get(`/tasks/${task.key}/activity`)).body;
      expect(entry).toMatchObject({ action: 'moved', actor: { type: 'system' }, changes });
      const deliveries = (await admin.get(`/boards/${b.key}/deliveries`)).body;
      expect(deliveries).toHaveLength(version - task.version);
      const { payload } = (await admin.get(`/boards/${b.key}/deliveries/${deliveries[0].id}`)).body;
      expect(payload).toMatchObject({
        actor: { type: 'system' },
        task: { key: task.key },
        changes,
      });
    };

    // The week starts again: its sprint is reopened and takes the tasks of the planned one.
    await db.update(sprints).set({ status: 'closed' }).where(eq(sprints.id, first.id));
    await rollOverDueSprints(db);
    await expectChange(second.name, first.name);

    const later = new Date(+new Date(first.endsAt) + 1000);
    await rollOverDueSprints(db, later);
    await expectChange(first.name, second.name);
    await rollOverDueSprints(db, later);
    expect((await b.get(task)).version).toBe(version);
  });

  it('records and announces the sprint lost and gained when switching them off and on', async () => {
    const b = await setup();
    const rules = [{ event: 'task.updated' }];
    await admin.post(`/boards/${b.key}/webhooks`, { name: 'n8n', url: 'http://n8n:5678/x', rules });
    const [first, second] = await b.list();
    const task = await b.create({ sprint: 'next' });
    await admin.patch(`/boards/${b.key}`, { sprintsEnabled: false });
    await admin.patch(`/boards/${b.key}`, { sprintsEnabled: true });
    expect((await b.get(task)).version).toBe(task.version + 2);
    const history = (await admin.get(`/tasks/${task.key}/activity`)).body;
    expect(history.slice(0, 2)).toMatchObject([
      { changes: [{ field: 'sprint', from: null, to: first.name }] },
      { changes: [{ field: 'sprint', from: second.name, to: null }] },
    ]);
    expect((await admin.get(`/boards/${b.key}/deliveries`)).body).toHaveLength(2);
  });

  it('leaves archived boards alone', async () => {
    const b = await setup();
    await admin.patch(`/boards/${b.key}`, { archived: true });
    const before = await db.select().from(sprints).where(eq(sprints.boardId, b.id));
    await rollOverDueSprints(db, new Date(Date.now() + 30 * DAY));
    expect(await db.select().from(sprints).where(eq(sprints.boardId, b.id))).toEqual(before);
  });
});
