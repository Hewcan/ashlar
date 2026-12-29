import {
  DEFAULT_STATUSES,
  type Agent,
  type agentCreateSchema,
  type Board,
  type boardCreateSchema,
  type BoardSummary,
  type boardUpdateSchema,
  type Label,
  type labelCreateSchema,
  type Status,
  type StatusCategory,
  type statusCreateSchema,
} from '@ashlar/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { Db, Executor, Tx } from '../db/client.ts';
import { uniqueViolation } from '../db/errors.ts';
import { agents, boards, labels, statuses, tasks } from '../db/schema.ts';
import { type Principal, requireBoard, requireGlobal, type Scope } from '../lib/access.ts';
import { AppError, badRequest, conflict, notFound } from '../lib/errors.ts';
import { syncSprints } from './sprints.ts';
import { applyChange, changeStatus } from './task-changes.ts';

export type BoardRow = typeof boards.$inferSelect;
export type StatusRow = typeof statuses.$inferSelect;

/** Categories the app relies on: claims, sprints and cleanup need a status in each of them. */
const REQUIRED_CATEGORIES: StatusCategory[] = ['backlog', 'todo', 'in_progress', 'done'];

async function translateDuplicates<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    const constraint = uniqueViolation(error);
    if (constraint === 'boards_key_unique')
      throw conflict('board_key_taken', 'Board key already in use');
    if (constraint) throw conflict('name_taken', 'That name is already in use');
    throw error;
  }
}

// --- Agents ---------------------------------------------------------------

export const listAgents = (db: Executor): Promise<Agent[]> =>
  db
    .select({ id: agents.id, slug: agents.slug, name: agents.name })
    .from(agents)
    .orderBy(agents.name);

export async function createAgent(
  db: Db,
  principal: Principal,
  input: z.output<typeof agentCreateSchema>,
): Promise<Agent> {
  requireGlobal(principal, 'admin');
  const [row] = await translateDuplicates(db.insert(agents).values(input).returning());
  return { id: row!.id, slug: row!.slug, name: row!.name };
}

export async function findAgent(db: Executor, slug: string) {
  const [agent] = await db.select().from(agents).where(eq(agents.slug, slug));
  if (!agent) throw badRequest('unknown_agent', `Unknown agent "${slug}"`);
  return agent;
}

// --- Boards ---------------------------------------------------------------

/** Loads a board by key and checks the caller's permission on it. */
export async function getBoard(
  db: Executor,
  principal: Principal,
  key: string,
  scope: Scope,
  options: { lock?: boolean } = {},
): Promise<BoardRow> {
  const query = db.select().from(boards).where(eq(boards.key, key.toUpperCase()));
  const [board] = options.lock ? await query.for('update') : await query;
  if (!board) throw notFound('Board');
  requireBoard(principal, board.id, scope);
  return board;
}

/** Serializes every change to the tasks of a board. Take it before locking any of them. */
export async function lockBoard(tx: Tx, boardId: string): Promise<BoardRow> {
  const [board] = await tx.select().from(boards).where(eq(boards.id, boardId)).for('update');
  if (!board) throw notFound('Board');
  return board;
}

const openTasks = sql<number>`(
  select count(*)::int from ${tasks} t join ${statuses} s on s.id = t.status_id
  where t.board_id = "boards"."id" and s.category <> 'done' and t.deleted_at is null
)`;

export const boardStatuses = (db: Executor, boardId: string): Promise<StatusRow[]> =>
  db.select().from(statuses).where(eq(statuses.boardId, boardId)).orderBy(asc(statuses.position));

const statusDto = ({ id, name, category, color, position }: StatusRow): Status => ({
  id,
  name,
  category,
  color,
  position,
});
const labelDto = ({ id, name, color }: typeof labels.$inferSelect): Label => ({ id, name, color });

async function summaries(db: Executor, boardId?: string): Promise<BoardSummary[]> {
  const rows = await db
    .select({ board: boards, agent: agents, openTasks })
    .from(boards)
    .leftJoin(agents, eq(agents.id, boards.agentId))
    .where(boardId ? eq(boards.id, boardId) : undefined)
    .orderBy(asc(boards.name));
  return rows.map(({ board, agent, openTasks }) => ({
    id: board.id,
    key: board.key,
    name: board.name,
    description: board.description,
    agent: agent && { id: agent.id, slug: agent.slug, name: agent.name },
    repoPath: board.repoPath,
    remoteUrl: board.remoteUrl,
    defaultBranch: board.defaultBranch,
    branchTemplate: board.branchTemplate,
    timezone: board.timezone,
    sprintsEnabled: board.sprintsEnabled,
    sprintCarryover: board.sprintCarryover,
    sprintStartDay: board.sprintStartDay,
    sprintStartTime: board.sprintStartTime,
    cleanupEnabled: board.cleanupEnabled,
    cleanupAfterDays: board.cleanupAfterDays,
    cleanupDeleteUnmerged: board.cleanupDeleteUnmerged,
    cleanupTime: board.cleanupTime,
    archived: board.archivedAt !== null,
    openTasks,
    createdAt: board.createdAt.toISOString(),
  }));
}

export async function listBoards(db: Executor, principal: Principal): Promise<BoardSummary[]> {
  const all = await summaries(db);
  return all.filter((board) => principal.boards.has(board.id) || principal.allBoards);
}

export async function boardDetails(db: Executor, boardId: string): Promise<Board> {
  const [summary] = await summaries(db, boardId);
  if (!summary) throw notFound('Board');
  const labelRows = await db
    .select()
    .from(labels)
    .where(eq(labels.boardId, boardId))
    .orderBy(asc(labels.name));
  return {
    ...summary,
    statuses: (await boardStatuses(db, boardId)).map(statusDto),
    labels: labelRows.map(labelDto),
  };
}

export async function createBoard(
  db: Db,
  principal: Principal,
  input: z.output<typeof boardCreateSchema>,
): Promise<Board> {
  requireGlobal(principal, 'admin');
  const { agent, ...values } = input;
  return translateDuplicates(
    db.transaction(async (tx) => {
      const agentId = agent ? (await findAgent(tx, agent)).id : null;
      const [board] = await tx
        .insert(boards)
        .values({ ...values, agentId })
        .returning();
      await tx
        .insert(statuses)
        .values(
          DEFAULT_STATUSES.map((status, position) => ({ ...status, position, boardId: board!.id })),
        );
      await syncSprints(tx, board!.id);
      return boardDetails(tx, board!.id);
    }),
  );
}

export async function updateBoard(
  db: Db,
  board: BoardRow,
  input: z.output<typeof boardUpdateSchema>,
): Promise<Board> {
  const { agent, archived, ...values } = input;
  const patch: Partial<typeof boards.$inferInsert> = values;
  if (agent !== undefined) patch.agentId = agent ? (await findAgent(db, agent)).id : null;
  if (archived !== undefined) patch.archivedAt = archived ? (board.archivedAt ?? new Date()) : null;
  return db.transaction(async (tx) => {
    await lockBoard(tx, board.id);
    if (Object.values(patch).some((value) => value !== undefined)) {
      await tx.update(boards).set(patch).where(eq(boards.id, board.id));
    }
    await syncSprints(tx, board.id);
    return boardDetails(tx, board.id);
  });
}

export async function deleteBoard(db: Db, board: BoardRow): Promise<void> {
  if (!board.archivedAt)
    throw conflict('board_not_archived', 'Archive the board before deleting it');
  await db.transaction(async (tx) => {
    await lockBoard(tx, board.id);
    // Tasks reference statuses without cascade, so they go first.
    await tx.delete(tasks).where(eq(tasks.boardId, board.id));
    await tx.delete(boards).where(eq(boards.id, board.id));
  });
}

// --- Statuses -------------------------------------------------------------

function pickStatus(rows: StatusRow[], id: string): StatusRow {
  const status = rows.find((row) => row.id === id);
  if (!status) throw notFound('Status');
  return status;
}

function requireAnother(rows: StatusRow[], status: StatusRow): void {
  const alone = !rows.some((row) => row.id !== status.id && row.category === status.category);
  if (alone && REQUIRED_CATEGORIES.includes(status.category)) {
    throw conflict(
      'last_status_of_category',
      `The board needs a status of category "${status.category}"`,
    );
  }
}

/** Status by id or case-insensitive name. */
export function resolveStatus(rows: StatusRow[], ref: string): StatusRow {
  const wanted = ref.toLowerCase();
  const status = rows.find((row) => row.id === wanted || row.name.toLowerCase() === wanted);
  if (!status) {
    const names = rows.map((row) => row.name).join(', ');
    throw new AppError(400, 'unknown_status', `Unknown status "${ref}". Available: ${names}`);
  }
  return status;
}

export async function createStatus(
  db: Db,
  board: BoardRow,
  input: z.output<typeof statusCreateSchema>,
): Promise<Status> {
  return translateDuplicates(
    db.transaction(async (tx) => {
      await lockBoard(tx, board.id);
      const rows = await boardStatuses(tx, board.id);
      const position = (rows.at(-1)?.position ?? -1) + 1;
      const [row] = await tx
        .insert(statuses)
        .values({ ...input, boardId: board.id, position })
        .returning();
      return statusDto(row!);
    }),
  );
}

export async function updateStatus(
  db: Db,
  principal: Principal,
  board: BoardRow,
  id: string,
  input: Partial<z.output<typeof statusCreateSchema>>,
): Promise<Status> {
  return translateDuplicates(
    db.transaction(async (tx) => {
      await lockBoard(tx, board.id);
      const rows = await boardStatuses(tx, board.id);
      const status = pickStatus(rows, id);
      const next = { ...status, ...input };
      if (next.category !== status.category) requireAnother(rows, status);
      await tx
        .update(statuses)
        .set({ name: next.name, category: next.category, color: next.color })
        .where(eq(statuses.id, id));
      if (next.category !== status.category) {
        const now = new Date();
        for (const task of await tx.select().from(tasks).where(eq(tasks.statusId, id))) {
          await applyChange(tx, principal, {
            task,
            action: 'updated',
            // `updatedAt` stays as it was: nobody has worked on these tasks.
            patch: {
              doneAt: next.category === 'done' ? (task.doneAt ?? now) : null,
              updatedAt: task.updatedAt,
            },
            changes: [{ field: 'statusCategory', from: status.category, to: next.category }],
          });
        }
        await syncSprints(tx, board.id);
      }
      return statusDto(next);
    }),
  );
}

export async function reorderStatuses(db: Db, board: BoardRow, ids: string[]): Promise<Status[]> {
  return db.transaction(async (tx) => {
    await lockBoard(tx, board.id);
    const rows = await boardStatuses(tx, board.id);
    if (new Set(ids).size !== rows.length || ids.length !== rows.length) {
      throw badRequest('invalid_order', 'Send every status of the board exactly once');
    }
    for (const [position, id] of ids.entries()) {
      pickStatus(rows, id);
      await tx.update(statuses).set({ position }).where(eq(statuses.id, id));
    }
    return (await boardStatuses(tx, board.id)).map(statusDto);
  });
}

export async function deleteStatus(
  db: Db,
  principal: Principal,
  board: BoardRow,
  id: string,
  moveTo?: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    await lockBoard(tx, board.id);
    const rows = await boardStatuses(tx, board.id);
    const status = pickStatus(rows, id);
    requireAnother(rows, status);
    const affected = await tx.select().from(tasks).where(eq(tasks.statusId, id)).for('update');
    if (affected.length > 0) {
      if (!moveTo || moveTo === id) {
        throw conflict(
          'status_has_tasks',
          `Choose another status for its ${affected.length} tasks`,
        );
      }
      const target = pickStatus(rows, moveTo);
      for (const task of affected) await changeStatus(tx, principal, board, rows, task, target.id);
    }
    await tx.delete(statuses).where(eq(statuses.id, id));
  });
}

// --- Labels ---------------------------------------------------------------

export async function createLabel(
  db: Db,
  board: BoardRow,
  input: z.output<typeof labelCreateSchema>,
): Promise<Label> {
  const [row] = await translateDuplicates(
    db
      .insert(labels)
      .values({ ...input, boardId: board.id })
      .returning(),
  );
  return labelDto(row!);
}

const labelOf = (board: BoardRow, id: string) =>
  and(eq(labels.id, id), eq(labels.boardId, board.id));

export async function updateLabel(
  db: Db,
  board: BoardRow,
  id: string,
  input: Partial<z.output<typeof labelCreateSchema>>,
): Promise<Label> {
  const [current] = await db.select().from(labels).where(labelOf(board, id));
  if (!current) throw notFound('Label');
  const next = { ...current, ...input };
  await translateDuplicates(
    db.update(labels).set({ name: next.name, color: next.color }).where(labelOf(board, id)).then(),
  );
  return labelDto(next);
}

export async function deleteLabel(db: Db, board: BoardRow, id: string): Promise<void> {
  const deleted = await db.delete(labels).where(labelOf(board, id)).returning({ id: labels.id });
  if (deleted.length === 0) throw notFound('Label');
}
