import { eq, sql } from 'drizzle-orm';
import type { ACTIVITY_ACTIONS, Comment } from '@ashlar/shared';
import type { Tx } from '../db/client.ts';
import { activity, type Change, tasks } from '../db/schema.ts';
import type { Principal } from '../lib/access.ts';
import type { BoardRow, StatusRow } from './boards.ts';
import { emit } from './events.ts';
import { notifyReview } from './notifications.ts';
import { placeTask } from './placement.ts';
import { taskDetails } from './task-view.ts';

export type TaskRow = typeof tasks.$inferSelect;
export type TaskPatch = Partial<typeof tasks.$inferInsert>;
export type ActivityAction = (typeof ACTIVITY_ACTIONS)[number];

export interface TaskChange {
  task: TaskRow;
  action: ActivityAction;
  patch: TaskPatch;
  changes: Change[];
  /** Present when the status changes. */
  transition?: { from: StatusRow; to: StatusRow };
  /** Present when a comment is edited or deleted. */
  comment?: Comment;
}

/** Single place where existing tasks are modified: bumps the version and records history. */
export async function applyChange(tx: Tx, principal: Principal, change: TaskChange): Promise<void> {
  const { task, action, patch, changes, transition, comment } = change;
  await tx
    .update(tasks)
    .set({ updatedAt: new Date(), ...patch, version: sql`${tasks.version} + 1` })
    .where(eq(tasks.id, task.id));
  await tx.insert(activity).values({ taskId: task.id, actor: principal.actor, action, changes });
  // Nobody is told about what happens to a task in the trash.
  if (task.deletedAt) return;

  const details = await taskDetails(tx, task.id);
  const base = { boardId: task.boardId, task: details };
  if (transition) {
    await notifyReview(tx, principal, details, transition.from.category);
    await emit(tx, principal, { type: 'task.status_changed', ...base, ...transition });
  }
  const others = changes.filter((item) => item.field !== 'status');
  if (others.length > 0) {
    await emit(tx, principal, { type: 'task.updated', ...base, changes: others, comment });
  }
}

/** Moves a task to another status, with everything that follows from it. */
export async function changeStatus(
  tx: Tx,
  principal: Principal,
  board: BoardRow,
  all: StatusRow[],
  task: TaskRow,
  status: string,
): Promise<void> {
  const placement = await placeTask(tx, board, all, task, { status });
  await applyChange(tx, principal, { task, action: 'moved', ...placement });
}
