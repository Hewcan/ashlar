import { and, eq, ne } from 'drizzle-orm';
import type { Executor, Tx } from '../db/client.ts';
import { type Change, sprints, type tasks } from '../db/schema.ts';
import { badRequest } from '../lib/errors.ts';
import { type BoardRow, resolveStatus, type StatusRow } from './boards.ts';

export type SprintRow = typeof sprints.$inferSelect;
type TaskRow = typeof tasks.$inferSelect;

export interface Placement {
  patch: Partial<typeof tasks.$inferInsert>;
  changes: Change[];
  transition?: { from: StatusRow; to: StatusRow };
}

export async function openSprints(db: Executor, boardId: string) {
  const rows = await db
    .select()
    .from(sprints)
    .where(and(eq(sprints.boardId, boardId), ne(sprints.status, 'closed')));
  return {
    active: rows.find((row) => row.status === 'active'),
    planned: rows.find((row) => row.status === 'planned'),
  };
}

type OpenSprints = Awaited<ReturnType<typeof openSprints>>;

function resolveSprint({ active, planned }: OpenSprints, ref: string): SprintRow {
  const sprint =
    ref === 'active'
      ? active
      : ref === 'next'
        ? planned
        : [active, planned].find((row) => row?.id === ref.toLowerCase());
  if (!sprint) throw badRequest('unknown_sprint', `"${ref}" is not an open sprint of this board`);
  return sprint;
}

/**
 * Works out where a task ends up when its status, its sprint or both change.
 *
 * On boards with sprints both go together: a task is in the backlog status if and only if it
 * has no sprint. Moving one drags the other, and if both are requested the status wins.
 * Pass a null task when creating it.
 */
export async function placeTask(
  tx: Tx,
  board: BoardRow,
  all: StatusRow[],
  task: TaskRow | null,
  want: { status?: string; sprint?: string | null },
): Promise<Placement> {
  const from = (task && all.find((status) => status.id === task.statusId)) ?? all[0]!;
  const first = (category: StatusRow['category']) => all.find((s) => s.category === category)!;
  let to = want.status === undefined ? from : resolveStatus(all, want.status);
  if (task && want.sprint === undefined && to === from) return { patch: {}, changes: [] };

  let sprintId = task?.sprintId ?? null;
  let open: OpenSprints = { active: undefined, planned: undefined };
  if (board.sprintsEnabled) {
    open = await openSprints(tx, board.id);
    if (want.sprint !== undefined) {
      sprintId = want.sprint === null ? null : resolveSprint(open, want.sprint).id;
      if (want.status === undefined) {
        if (sprintId === null) to = to.category === 'backlog' ? to : first('backlog');
        else if (to.category === 'backlog') to = first('todo');
      }
    }
    const isOpen = [open.active, open.planned].some((sprint) => sprint?.id === sprintId);
    if (to.category === 'backlog') sprintId = null;
    else if (!isOpen) sprintId = open.active?.id ?? null;
  } else if (want.sprint) {
    throw badRequest('sprints_disabled', 'This board does not use sprints');
  }

  const patch: Placement['patch'] = {};
  const changes: Change[] = [];
  if (to !== from || !task) {
    const now = new Date();
    patch.statusId = to.id;
    patch.startedAt = task?.startedAt ?? (to.category === 'in_progress' ? now : null);
    patch.doneAt = to.category === 'done' ? (task?.doneAt ?? now) : null;
    changes.push({ field: 'status', from: from.name, to: to.name });
  }
  if (sprintId !== (task?.sprintId ?? null)) {
    patch.sprintId = sprintId;
    const name = async (id: string | null) => {
      if (!id) return null;
      const known = [open.active, open.planned].find((sprint) => sprint?.id === id);
      if (known) return known.name;
      const [row] = await tx.select().from(sprints).where(eq(sprints.id, id));
      return row?.name ?? null;
    };
    changes.push({
      field: 'sprint',
      from: await name(task?.sprintId ?? null),
      to: await name(sprintId),
    });
  }
  return { patch, changes, transition: to === from ? undefined : { from, to } };
}
