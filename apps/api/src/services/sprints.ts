import type { Sprint, SprintSummary } from '@ashlar/shared';
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  notInArray,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import type { Db, Executor, Tx } from '../db/client.ts';
import { agents, boards, sprints, statuses, tasks } from '../db/schema.ts';
import type { Principal } from '../lib/access.ts';
import { notFound } from '../lib/errors.ts';
import { sprintWindow } from '../lib/sprint-window.ts';
import { type BoardRow, boardStatuses, lockBoard } from './boards.ts';
import { emit } from './events.ts';
import { openSprints, type SprintRow } from './placement.ts';
import { applyChange } from './task-changes.ts';
import { USER } from './task-view.ts';

const SYSTEM: Principal = {
  actor: { type: 'system', name: 'Ashlar' },
  allBoards: 'admin',
  boards: new Map(),
};

const toSprint = (row: SprintRow): Sprint => ({
  id: row.id,
  name: row.name,
  status: row.status,
  startsAt: row.startsAt.toISOString(),
  endsAt: row.endsAt.toISOString(),
  closedAt: row.closedAt?.toISOString() ?? null,
});

// --- Reading --------------------------------------------------------------

/** Active first, then the planned one, then closed ones from newest to oldest. */
export async function listSprints(db: Executor, boardId: string, limit: number): Promise<Sprint[]> {
  const rows = await db
    .select()
    .from(sprints)
    .where(eq(sprints.boardId, boardId))
    .orderBy(
      sql`case ${sprints.status} when 'active' then 0 when 'planned' then 1 else 2 end`,
      desc(sprints.startsAt),
    )
    .limit(limit);
  return rows.map(toSprint);
}

async function summarize(db: Executor, sprintId: string): Promise<Omit<SprintSummary, 'sprint'>> {
  const rows = await db
    .select({ task: tasks, status: statuses, boardKey: boards.key, agent: agents.name })
    .from(tasks)
    .innerJoin(statuses, eq(statuses.id, tasks.statusId))
    .innerJoin(boards, eq(boards.id, tasks.boardId))
    .leftJoin(agents, eq(agents.id, tasks.agentId))
    .where(and(eq(tasks.sprintId, sprintId), isNull(tasks.deletedAt)))
    .orderBy(asc(statuses.position), asc(tasks.rank));
  const done = rows.filter(({ status }) => status.category === 'done');
  const points = (list: typeof rows) =>
    list.reduce((sum, { task }) => sum + (task.estimate ?? 0), 0);
  return {
    total: rows.length,
    completed: done.length,
    totalPoints: points(rows),
    completedPoints: points(done),
    tasks: rows.map(({ task, status, boardKey, agent }) => ({
      key: `${boardKey}-${task.number}`,
      title: task.title,
      status: status.name,
      category: status.category,
      assignee: agent ?? (task.assignedToUser ? USER.name : null),
      estimate: task.estimate,
    })),
  };
}

/** `ref` is a sprint id, "active" or "next". */
export async function sprintSummary(db: Db, boardId: string, ref: string): Promise<SprintSummary> {
  const byRef =
    ref === 'active'
      ? eq(sprints.status, 'active')
      : ref === 'next'
        ? eq(sprints.status, 'planned')
        : eq(sql`${sprints.id}::text`, ref.toLowerCase());
  const [row] = await db
    .select()
    .from(sprints)
    .where(and(eq(sprints.boardId, boardId), byRef));
  if (!row) throw notFound('Sprint');
  const summary = row.status === 'closed' ? row.summary : null;
  return { sprint: toSprint(row), ...(summary ?? (await summarize(db, row.id))) };
}

// --- Rollover -------------------------------------------------------------

async function close(tx: Tx, active: SprintRow, now: Date): Promise<SprintRow> {
  const summary = await summarize(tx, active.id);
  const [closed] = await tx
    .update(sprints)
    .set({ status: 'closed', closedAt: now, summary })
    .where(eq(sprints.id, active.id))
    .returning();
  return closed!;
}

/** Moves the matching tasks to a sprint, or out of any. Each one keeps a trace in its history. */
async function changeSprint(tx: Tx, where: SQL | undefined, to: SprintRow | null): Promise<void> {
  const rows = await tx
    .select({ task: tasks, from: sprints.name })
    .from(tasks)
    .leftJoin(sprints, eq(sprints.id, tasks.sprintId))
    .where(where);
  for (const { task, from } of rows) {
    await applyChange(tx, SYSTEM, {
      task,
      action: 'moved',
      // `updatedAt` stays as it was: nobody has worked on these tasks.
      patch: { sprintId: to?.id ?? null, updatedAt: task.updatedAt },
      changes: [{ field: 'sprint', from, to: to?.name ?? null }],
    });
  }
}

/** Backlog tasks are left out: `adoptTasks` takes them out of any sprint. */
const unfinishedInClosed = (tx: Tx, boardId: string) =>
  tx
    .select({ task: tasks, status: statuses, sprint: sprints.name })
    .from(tasks)
    .innerJoin(statuses, eq(statuses.id, tasks.statusId))
    .innerJoin(sprints, eq(sprints.id, tasks.sprintId))
    .where(
      and(
        eq(sprints.boardId, boardId),
        eq(sprints.status, 'closed'),
        notInArray(statuses.category, ['backlog', 'done']),
      ),
    );

/**
 * Unfinished work follows the policy of the board. Each task keeps a trace in its history.
 * Looks at every closed sprint, because switching sprints off closes one without a next.
 */
async function carryOver(tx: Tx, board: BoardRow, next: SprintRow) {
  const unfinished = await unfinishedInClosed(tx, board.id);
  if (unfinished.length === 0) return;
  if (board.sprintCarryover === 'next_sprint') {
    const ids = unfinished.map(({ task }) => task.id);
    await changeSprint(tx, inArray(tasks.id, ids), next);
    return;
  }
  const backlog = (await boardStatuses(tx, board.id)).find((s) => s.category === 'backlog')!;
  for (const { task, status, sprint } of unfinished) {
    await applyChange(tx, SYSTEM, {
      task,
      action: 'moved',
      patch: { sprintId: null, statusId: backlog.id, doneAt: null },
      changes: [
        { field: 'status', from: status.name, to: backlog.name },
        { field: 'sprint', from: sprint, to: null },
      ],
      transition: { from: status, to: backlog },
    });
  }
}

/** Starts the week that contains `now`, reusing the planned sprint so its tasks come along. */
async function start(tx: Tx, board: BoardRow, planned: SprintRow | undefined, now: Date) {
  const values = { ...sprintWindow(board, now), status: 'active' as const };
  const [previous] = await tx
    .select()
    .from(sprints)
    .where(and(eq(sprints.boardId, board.id), eq(sprints.startsAt, values.startsAt)));
  // Sprints were switched off and on again within the same week: reopen that one.
  if (previous && previous.id !== planned?.id) {
    if (planned) {
      await changeSprint(tx, eq(tasks.sprintId, planned.id), { ...previous, ...values });
      await tx.delete(sprints).where(eq(sprints.id, planned.id));
    }
    const [row] = await tx
      .update(sprints)
      .set({ ...values, closedAt: null, summary: null })
      .where(eq(sprints.id, previous.id))
      .returning();
    return row!;
  }
  const [row] = planned
    ? await tx.update(sprints).set(values).where(eq(sprints.id, planned.id)).returning()
    : await tx
        .insert(sprints)
        .values({ ...values, boardId: board.id })
        .returning();
  return row!;
}

/** Keeps exactly one planned sprint, right after the active one. */
async function plan(tx: Tx, board: BoardRow, active: SprintRow): Promise<void> {
  const values = sprintWindow(board, active.endsAt);
  await tx
    .insert(sprints)
    .values({ ...values, status: 'planned', boardId: board.id })
    .onConflictDoUpdate({
      target: sprints.boardId,
      targetWhere: sql`${sprints.status} = 'planned'`,
      set: values,
    });
}

/** Restores "in the backlog status if and only if without sprint" for unfinished tasks. */
async function adoptTasks(tx: Tx, board: BoardRow, active: SprintRow): Promise<void> {
  const inCategories = (condition: ReturnType<typeof sql>) =>
    inArray(
      tasks.statusId,
      tx
        .select({ id: statuses.id })
        .from(statuses)
        .where(and(eq(statuses.boardId, board.id), condition)),
    );
  await changeSprint(
    tx,
    and(isNull(tasks.sprintId), inCategories(sql`${statuses.category} not in ('backlog', 'done')`)),
    active,
  );
  await changeSprint(
    tx,
    and(isNotNull(tasks.sprintId), inCategories(sql`${statuses.category} = 'backlog'`)),
    null,
  );
}

/**
 * Brings the sprints of a board up to date: closes what is over, starts the current week and
 * plans the next one. Running it again changes nothing. After several weeks of downtime it
 * goes straight to the current week, without creating empty sprints in between.
 */
export async function syncSprints(tx: Tx, boardId: string, now = new Date()): Promise<void> {
  const board = await lockBoard(tx, boardId);
  const { active, planned } = await openSprints(tx, boardId);

  if (!board.sprintsEnabled) {
    if (active) await close(tx, active, now);
    // Removing the planned sprint leaves its tasks without sprint, in their current status.
    if (planned) {
      await changeSprint(tx, eq(tasks.sprintId, planned.id), null);
      await tx.delete(sprints).where(eq(sprints.id, planned.id));
    }
    return;
  }
  if (board.archivedAt) return;

  let current = active;
  if (active && active.endsAt > now) {
    // The schedule may have changed since it started.
    const { endsAt } = sprintWindow(board, now);
    if (+endsAt !== +active.endsAt) {
      await tx.update(sprints).set({ endsAt }).where(eq(sprints.id, active.id));
      current = { ...active, endsAt };
    }
  } else {
    const closed = active && (await close(tx, active, now));
    current = await start(tx, board, planned, now);
    await carryOver(tx, board, current);
    if (closed) {
      const { tasks: all, ...totals } = closed.summary!;
      await emit(tx, SYSTEM, {
        type: 'sprint.closed',
        boardId,
        extra: {
          sprint: toSprint(closed),
          summary: { ...totals, unfinished: all.filter((task) => task.category !== 'done') },
          carryover: board.sprintCarryover,
          nextSprint: toSprint(current),
        },
      });
    }
    await emit(tx, SYSTEM, {
      type: 'sprint.started',
      boardId,
      extra: { sprint: toSprint(current) },
    });
  }
  await adoptTasks(tx, board, current!);
  await plan(tx, board, current!);
}

/** Worker task. Each board has its own transaction, so one failure does not stop the rest. */
export async function rollOverDueSprints(db: Db, now = new Date()): Promise<number> {
  const due = await db
    .select({ id: boards.id })
    .from(boards)
    .leftJoin(sprints, and(eq(sprints.boardId, boards.id), eq(sprints.status, 'active')))
    .where(
      and(
        eq(boards.sprintsEnabled, true),
        isNull(boards.archivedAt),
        or(isNull(sprints.id), lte(sprints.endsAt, now)),
      ),
    );
  const results = await Promise.allSettled(
    due.map(({ id }) => db.transaction((tx) => syncSprints(tx, id, now))),
  );
  const errors = results.flatMap((result) => (result.status === 'rejected' ? [result.reason] : []));
  if (errors.length > 0) throw new AggregateError(errors, 'Some boards could not change sprint');
  return due.length;
}
