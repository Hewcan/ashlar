import {
  type CleanupItem,
  type CleanupResult,
  type cleanupResultInputSchema,
  isBranchName,
  type MergeStatus,
} from '@ashlar/shared';
import { and, asc, desc, eq, inArray, isNotNull, isNull, type SQL, sql } from 'drizzle-orm';
import { DateTime } from 'luxon';
import type { z } from 'zod';
import type { Db, Executor } from '../db/client.ts';
import { activity, agents, boards, branchCleanups, statuses, tasks } from '../db/schema.ts';
import type { Principal } from '../lib/access.ts';
import { conflict } from '../lib/errors.ts';
import { type BoardRow, lockBoard } from './boards.ts';
import { emit } from './events.ts';
import { lockTask } from './tasks.ts';

const SYSTEM: Principal = {
  actor: { type: 'system', name: 'Ashlar' },
  allBoards: 'admin',
  boards: new Map(),
};

/** `git push --delete` also resolves `heads/main` and `refs/heads/main` to `main`. */
const shortName = (branch: string) => branch.replace(/^(refs\/)?heads\//, '');

/** The safest option always wins. Nothing is deleted unless it is known to be merged. */
function decide(
  board: BoardRow,
  branch: string,
  merge: MergeStatus,
  inUse: boolean,
): Pick<CleanupItem, 'action' | 'reason'> {
  if (shortName(branch) === shortName(board.defaultBranch)) {
    return { action: 'report_only', reason: 'default_branch' };
  }
  // Saved before the names were validated.
  if (!isBranchName(branch)) return { action: 'report_only', reason: 'invalid_branch' };
  if (inUse) return { action: 'report_only', reason: 'in_use' };
  if (merge === 'merged') return { action: 'delete', reason: 'merged' };
  if (board.cleanupDeleteUnmerged) return { action: 'delete', reason: 'unmerged_allowed' };
  if (merge === 'unmerged') return { action: 'report_only', reason: 'unmerged' };
  return { action: 'verify', reason: 'unknown_merge' };
}

/** Finished tasks whose branch has not been completely removed yet. */
async function dueItems(db: Executor, scope: SQL | undefined, now: Date): Promise<CleanupItem[]> {
  const inUse = sql<boolean>`exists (
    select 1 from ${tasks} other join ${statuses} s on s.id = other.status_id
    where other.board_id = "tasks"."board_id" and other.id <> "tasks"."id"
      and other.branch = "tasks"."branch" and s.category <> 'done'
      and other.deleted_at is null
  )`;
  // Skipped and failed branches stay on the list until someone deals with them.
  const alreadyClean = sql`exists (
    select 1 from ${branchCleanups} c
    where c.task_id = "tasks"."id" and c.branch = "tasks"."branch"
      and c.local in ('deleted', 'not_found') and c.remote in ('deleted', 'not_found')
  )`;
  const rows = await db
    .select({ task: tasks, board: boards, agent: agents.slug, inUse })
    .from(tasks)
    .innerJoin(boards, eq(boards.id, tasks.boardId))
    .innerJoin(statuses, eq(statuses.id, tasks.statusId))
    .leftJoin(agents, eq(agents.id, boards.agentId))
    .where(
      and(
        scope,
        eq(boards.cleanupEnabled, true),
        isNull(boards.archivedAt),
        eq(statuses.category, 'done'),
        isNull(tasks.deletedAt),
        isNotNull(tasks.branch),
        sql`${tasks.doneAt} <= ${now.toISOString()}::timestamptz - make_interval(days => ${boards.cleanupAfterDays})`,
        sql`not ${alreadyClean}`,
      ),
    )
    .orderBy(asc(boards.key), asc(tasks.doneAt));
  return rows.map(({ task, board, agent, inUse }) => ({
    task: `${board.key}-${task.number}`,
    title: task.title,
    board: board.key,
    agent,
    repoPath: board.repoPath,
    remoteUrl: board.remoteUrl,
    defaultBranch: board.defaultBranch,
    branch: task.branch!,
    prUrl: task.prUrl,
    mergeStatus: task.mergeStatus,
    ...decide(board, task.branch!, task.mergeStatus, inUse),
    doneAt: task.doneAt!.toISOString(),
  }));
}

/** Limits a query to one board or to the ones the caller can see. */
function scopeOf(principal: Principal, board?: BoardRow): SQL | undefined {
  if (board) return eq(boards.id, board.id);
  return principal.allBoards ? undefined : inArray(boards.id, [...principal.boards.keys()]);
}

export const listDue = (db: Db, principal: Principal, board?: BoardRow, now = new Date()) =>
  dueItems(db, scopeOf(principal, board), now);

export async function listResults(
  db: Db,
  principal: Principal,
  board: BoardRow | undefined,
  limit: number,
): Promise<CleanupResult[]> {
  const rows = await db
    .select({ result: branchCleanups, number: tasks.number, boardKey: boards.key })
    .from(branchCleanups)
    .innerJoin(tasks, eq(tasks.id, branchCleanups.taskId))
    .innerJoin(boards, eq(boards.id, tasks.boardId))
    .where(and(scopeOf(principal, board), isNull(tasks.deletedAt)))
    .orderBy(desc(branchCleanups.createdAt))
    .limit(limit);
  return rows.map(({ result, number, boardKey }) => toResult(result, `${boardKey}-${number}`));
}

const toResult = (row: typeof branchCleanups.$inferSelect, task: string): CleanupResult => ({
  id: row.id,
  task,
  branch: row.branch,
  local: row.local,
  remote: row.remote,
  reason: row.reason,
  actor: row.actor,
  createdAt: row.createdAt.toISOString(),
});

export async function recordResult(
  db: Db,
  principal: Principal,
  key: string,
  input: z.output<typeof cleanupResultInputSchema>,
): Promise<CleanupResult> {
  return db.transaction(async (tx) => {
    const { task } = await lockTask(tx, principal, key);
    if (task.branch !== input.branch) {
      throw conflict('branch_changed', `The branch of the task is now "${task.branch ?? ''}"`);
    }
    const { branch, local, remote, reason = null } = input;
    const [row] = await tx
      .insert(branchCleanups)
      .values({ taskId: task.id, branch, local, remote, reason, actor: principal.actor })
      .returning();
    if (input.mergeStatus) {
      await tx.update(tasks).set({ mergeStatus: input.mergeStatus }).where(eq(tasks.id, task.id));
    }
    await tx.insert(activity).values({
      taskId: task.id,
      actor: principal.actor,
      action: 'branch_cleaned',
      changes: [
        { field: 'localBranch', from: branch, to: local },
        { field: 'remoteBranch', from: branch, to: remote },
        ...(reason ? [{ field: 'cleanupReason', to: reason }] : []),
      ],
    });
    return toResult(row!, key);
  });
}

/** Worker task: once a day per board, after its configured time, announces what is due. */
export async function announceCleanups(db: Db, now = new Date()): Promise<number> {
  const candidates = await db
    .select()
    .from(boards)
    .where(and(eq(boards.cleanupEnabled, true), isNull(boards.archivedAt)));
  let announced = 0;
  for (const { id, timezone } of candidates) {
    const local = DateTime.fromJSDate(now, { zone: timezone });
    const today = local.toISODate()!;
    const isDue = (board: BoardRow) =>
      (board.cleanupCheckedOn ?? '') < today && local.toFormat('HH:mm') >= board.cleanupTime;
    if (!isDue(candidates.find((board) => board.id === id)!)) continue;
    await db.transaction(async (tx) => {
      const board = await lockBoard(tx, id);
      if (!isDue(board)) return;
      await tx.update(boards).set({ cleanupCheckedOn: today }).where(eq(boards.id, id));
      const items = await dueItems(tx, eq(boards.id, id), now);
      if (items.length === 0) return;
      await emit(tx, SYSTEM, {
        type: 'task.cleanup_due',
        boardId: id,
        extra: {
          cleanup: {
            afterDays: board.cleanupAfterDays,
            deleteUnmerged: board.cleanupDeleteUnmerged,
            items,
          },
        },
      });
      announced++;
    });
  }
  return announced;
}
