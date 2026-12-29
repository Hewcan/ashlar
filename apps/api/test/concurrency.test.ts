import { eq, sql } from 'drizzle-orm';
import { expect, it } from 'vitest';
import type { Tx } from '../src/db/client.ts';
import { agents, boards, comments, sprints, tasks } from '../src/db/schema.ts';
import type { Principal } from '../src/lib/access.ts';
import { deleteBoard } from '../src/services/boards.ts';
import { syncSprints } from '../src/services/sprints.ts';
import {
  addComment,
  claimTask,
  deleteTask,
  restoreTask,
  updateTask,
} from '../src/services/tasks.ts';
import { setupApp } from './helpers.ts';

const { admin, db } = await setupApp({ N8N_URL: 'http://n8n:5678' });
const [agent] = await db.insert(agents).values({ slug: 'bot', name: 'Bot' }).returning();
const bot: Principal = {
  actor: { type: 'agent', name: 'Bot' },
  agentId: agent!.id,
  allBoards: 'admin',
  boards: new Map(),
};

let count = 0;
async function setup(extra: object = {}) {
  const key = `C${++count}`;
  const { id } = (await admin.post('/boards', { key, name: key, ...extra })).body;
  const [first, second] = (await admin.get(`/boards/${key}/sprints`)).body;
  const later = new Date(+new Date(first.endsAt) + 1000);
  return {
    key,
    id: id as string,
    first,
    second,
    create: async (input: object = {}): Promise<string> =>
      (await admin.post('/tasks', { board: key, title: 't', ...input })).body.key,
    rollOver: () => db.transaction((tx) => syncSprints(tx, id, later)),
  };
}
const get = async (key: string) => (await admin.get(`/tasks/${key}`)).body;

/** Resolves once exactly `expected` transactions of this database are waiting for a lock. */
async function waiting(expected: number) {
  const blocked = async () => {
    const { rows } = await db.execute<{ n: number }>(sql`
      select count(*)::int as n from pg_stat_activity
      where datname = current_database() and wait_event_type = 'Lock'`);
    return rows[0]!.n;
  };
  await expect.poll(blocked, { interval: 10, timeout: 5000 }).toBe(expected);
}

/** Holds some rows, starts each operation once the previous one is stuck, and lets them go. */
async function interleave(
  hold: (tx: Tx) => Promise<unknown>,
  ...operations: (() => Promise<unknown>)[]
) {
  const running: Promise<unknown>[] = [];
  await db.transaction(async (tx) => {
    await hold(tx);
    for (const operation of operations) {
      const promise = operation();
      promise.catch(() => undefined);
      running.push(promise);
      await waiting(running.length);
    }
  });
  await Promise.all(running);
}

// Assigning a task checks the foreign key to its agent, which stops the edit just before commit.
const holdAgent = (tx: Tx) =>
  tx.select().from(agents).where(eq(agents.id, agent!.id)).for('update');

it('does not send a task that is being finished to the backlog', async () => {
  const b = await setup({ sprintCarryover: 'backlog' });
  const task = await b.create({ status: 'En curso' });
  await interleave(
    holdAgent,
    () => updateTask(db, bot, task, { status: 'Finalizado', assignee: 'bot' }),
    b.rollOver,
  );
  expect(await get(task)).toMatchObject({
    status: { category: 'done' },
    sprint: { id: b.first.id },
  });
});

it('does not leave a task that is being claimed in the closed sprint', async () => {
  const b = await setup();
  const task = await b.create();
  await interleave(holdAgent, () => claimTask(db, bot, task), b.rollOver);
  expect(await get(task)).toMatchObject({
    status: { category: 'in_progress' },
    sprint: { id: b.second.id, status: 'active' },
  });
});

// The events of a task reference its board, so a webhook makes these operations need both rows.
it.each([
  ['commenting', (task: string) => addComment(db, bot, task, 'hi')],
  ['editing', (task: string) => updateTask(db, bot, task, { title: 'new' })],
])('does not deadlock when %s during the rollover', async (_, operation) => {
  const b = await setup();
  const task = await b.create({ status: 'En curso' });
  const rules = [{ event: 'comment.added' }, { event: 'task.updated' }];
  const hook = { name: 'n8n', url: 'http://n8n:5678/x', rules };
  expect((await admin.post(`/boards/${b.key}/webhooks`, hook)).status).toBe(201);
  await interleave(
    (tx) => tx.select().from(sprints).where(eq(sprints.id, b.first.id)).for('update'),
    b.rollOver,
    () => operation(task),
  );
  expect((await get(task)).sprint.id).toBe(b.second.id);
});

it('moves a task deleted during the rollover to the next sprint too', async () => {
  const b = await setup();
  const task = await b.create({ status: 'En curso' });
  await interleave(
    (tx) => tx.select().from(tasks).where(eq(tasks.boardId, b.id)).for('update'),
    () => deleteTask(db, bot, task),
    b.rollOver,
  );
  expect((await admin.get(`/tasks/${task}`)).status).toBe(404);
  expect((await restoreTask(db, bot, task)).sprint?.id).toBe(b.second.id);
});

// Deleting a board cascades to the comments, which stops it with its tasks already locked.
const holdComment = (id: string) => (tx: Tx) =>
  tx.select().from(comments).where(eq(comments.id, id)).for('update');

it('does not deadlock when deleting a board while one of its tasks is claimed', async () => {
  const b = await setup();
  const task = await b.create();
  const comment = await addComment(db, bot, task, 'hi');
  await admin.patch(`/boards/${b.key}`, { archived: true });
  const [board] = await db.select().from(boards).where(eq(boards.id, b.id));
  await interleave(
    holdComment(comment.id),
    () => deleteBoard(db, board!),
    () => claimTask(db, bot, task).catch((error) => expect(error).toMatchObject({ status: 404 })),
  );
  expect((await admin.get(`/boards/${b.key}`)).status).toBe(404);
});
