import { eq, sql } from 'drizzle-orm';
import type { ACTIVITY_ACTIONS } from '@ashlar/shared';
import type { Tx } from '../db/client.ts';
import { activity, type Change, tasks } from '../db/schema.ts';
import type { Principal } from '../lib/access.ts';
import type { BoardRow, StatusRow } from './boards.ts';
import { emit } from './events.ts';
import { taskDetails } from './task-view.ts';

export type TaskRow = typeof tasks.$inferSelect;
export type TaskPatch = Partial<typeof tasks.$inferInsert>;
export type ActivityAction = (typeof ACTIVITY_ACTIONS)[number];

/** Columns that follow from entering a status. */
export function statusPatch(task: Pick<TaskRow, 'startedAt' | 'doneAt'>, to: StatusRow): TaskPatch {
  const now = new Date();
  return {
    statusId: to.id,
    startedAt: task.startedAt ?? (to.category === 'in_progress' ? now : null),
    doneAt: to.category === 'done' ? (task.doneAt ?? now) : null,
  };
}

export interface TaskChange {
  board: BoardRow;
  task: TaskRow;
  action: ActivityAction;
  patch: TaskPatch;
  changes: Change[];
  /** Present when the status changes. */
  transition?: { from: StatusRow; to: StatusRow };
}

/** Single place where existing tasks are modified: bumps the version and records history. */
export async function applyChange(tx: Tx, principal: Principal, change: TaskChange): Promise<void> {
  const { task, action, patch, changes, transition } = change;
  await tx
    .update(tasks)
    .set({ ...patch, version: sql`${tasks.version} + 1`, updatedAt: new Date() })
    .where(eq(tasks.id, task.id));
  await tx.insert(activity).values({ taskId: task.id, actor: principal.actor, action, changes });

  const details = await taskDetails(tx, task.id);
  const base = { boardId: task.boardId, task: details };
  if (transition) {
    await emit(tx, principal, { type: 'task.status_changed', ...base, ...transition });
  }
  const others = changes.filter((item) => item.field !== 'status');
  if (others.length > 0) {
    await emit(tx, principal, { type: 'task.updated', ...base, changes: others });
  }
}

export async function changeStatus(
  tx: Tx,
  principal: Principal,
  board: BoardRow,
  task: TaskRow,
  from: StatusRow,
  to: StatusRow,
): Promise<void> {
  await applyChange(tx, principal, {
    board,
    task,
    action: 'moved',
    patch: statusPatch(task, to),
    changes: [{ field: 'status', from: from.name, to: to.name }],
    transition: { from, to },
  });
}
