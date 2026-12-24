import {
  type Activity,
  type Assignee,
  type Comment,
  type Label,
  type Task,
  type taskCreateSchema,
  type taskMoveSchema,
  type TaskPage,
  type taskQuerySchema,
  type TaskSummary,
  type taskUpdateSchema,
} from '@ashlar/shared';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNull,
  lt,
  ne,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import { generateKeyBetween } from 'fractional-indexing';
import type { z } from 'zod';
import type { Db, Executor, Tx } from '../db/client.ts';
import {
  activity,
  agents,
  boards,
  type Change,
  comments,
  labels,
  statuses,
  taskLabels,
  tasks,
} from '../db/schema.ts';
import { type Principal, requireBoard, type Scope } from '../lib/access.ts';
import { branchName } from '../lib/branch.ts';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.ts';
import {
  type BoardRow,
  boardStatuses,
  findAgent,
  getBoard,
  lockBoard,
  resolveStatus,
} from './boards.ts';
import { applyChange, statusPatch, type TaskPatch, type TaskRow } from './task-changes.ts';

const USER: Assignee = { type: 'user', slug: 'user', name: 'Yo' };
const NEW_LABEL_COLORS = ['#8A8378', '#B07A4A', '#5E7F5A', '#7D5A7B', '#C99A2E', '#A34A3A'];

// --- Reading --------------------------------------------------------------

const taskLabelList = sql<Label[]>`coalesce((
  select json_agg(json_build_object('id', l.id, 'name', l.name, 'color', l.color) order by lower(l.name))
  from ${taskLabels} tl join ${labels} l on l.id = tl.label_id where tl.task_id = "tasks"."id"
), '[]'::json)`;
const commentCount = sql<number>`(
  select count(*)::int from ${comments} c where c.task_id = "tasks"."id"
)`;

const selection = {
  task: tasks,
  status: statuses,
  board: boards,
  agent: agents,
  labels: taskLabelList,
  commentCount,
};

const selectTasks = (db: Executor) =>
  db
    .select(selection)
    .from(tasks)
    .innerJoin(statuses, eq(statuses.id, tasks.statusId))
    .innerJoin(boards, eq(boards.id, tasks.boardId))
    .leftJoin(agents, eq(agents.id, tasks.agentId))
    .$dynamic();

type JoinedTask = Awaited<ReturnType<typeof selectTasks>>[number];

function toSummary({ task, status, board, agent, labels, commentCount }: JoinedTask): TaskSummary {
  return {
    id: task.id,
    key: `${board.key}-${task.number}`,
    board: board.key,
    title: task.title,
    status: { id: status.id, name: status.name, category: status.category, color: status.color },
    priority: task.priority,
    labels,
    assignee: agent
      ? { type: 'agent', slug: agent.slug, name: agent.name }
      : task.assignedToUser
        ? USER
        : null,
    estimate: task.estimate,
    branch: task.branch,
    prUrl: task.prUrl,
    mergeStatus: task.mergeStatus,
    commentCount,
    rank: task.rank,
    version: task.version,
    createdAt: task.createdAt.toISOString(),
    updatedAt: task.updatedAt.toISOString(),
    startedAt: task.startedAt?.toISOString() ?? null,
    doneAt: task.doneAt?.toISOString() ?? null,
  };
}

export async function taskDetails(db: Executor, taskId: string): Promise<Task> {
  const [row] = await selectTasks(db).where(eq(tasks.id, taskId));
  if (!row) throw notFound('Task');
  const { task, board } = row;
  return {
    ...toSummary(row),
    description: task.description,
    suggestedBranch: branchName(board.branchTemplate, {
      board: board.key,
      number: task.number,
      title: task.title,
    }),
    createdBy: task.createdBy,
  };
}

/** Finds a task by key and checks the caller's permission on its board. */
export async function getTask(
  db: Executor,
  principal: Principal,
  key: string,
  scope: Scope,
): Promise<{ task: TaskRow; board: BoardRow }> {
  const [boardKey, number] = key.split('-');
  const [row] = await db
    .select({ task: tasks, board: boards })
    .from(tasks)
    .innerJoin(boards, eq(boards.id, tasks.boardId))
    .where(and(eq(boards.key, boardKey!), eq(tasks.number, Number(number))));
  if (!row) throw notFound('Task');
  requireBoard(principal, row.board.id, scope);
  return row;
}

/** Same as getTask, but the row stays locked until the transaction ends. */
export async function lockTask(tx: Tx, principal: Principal, key: string) {
  const { task, board } = await getTask(tx, principal, key, 'write');
  const [locked] = await tx.select().from(tasks).where(eq(tasks.id, task.id)).for('update');
  if (!locked) throw notFound('Task');
  return { task: locked, board };
}

const escapeLike = (text: string) => text.replace(/[\\%_]/g, '\\$&');

function assigneeFilter(slug: string): SQL | undefined {
  if (slug === 'user') return eq(tasks.assignedToUser, true);
  if (slug === 'none') return and(eq(tasks.assignedToUser, false), isNull(tasks.agentId));
  return eq(agents.slug, slug);
}

const SORT_COLUMNS = {
  rank: [boards.key, tasks.rank],
  key: [boards.key, tasks.number],
  title: [sql`lower(${tasks.title})`],
  priority: [tasks.priority],
  status: [statuses.position],
  createdAt: [tasks.createdAt],
  updatedAt: [tasks.updatedAt],
};

export async function listTasks(
  db: Db,
  principal: Principal,
  query: z.output<typeof taskQuerySchema>,
): Promise<TaskPage> {
  const filters: (SQL | undefined)[] = [];
  if (query.board) {
    filters.push(eq(tasks.boardId, (await getBoard(db, principal, query.board, 'read')).id));
  } else {
    filters.push(isNull(boards.archivedAt));
    if (!principal.allBoards) filters.push(inArray(tasks.boardId, [...principal.boards.keys()]));
  }
  if (query.status?.length) {
    const wanted = query.status.map((status) => status.toLowerCase());
    filters.push(
      or(inArray(sql`${statuses.id}::text`, wanted), inArray(sql`lower(${statuses.name})`, wanted)),
    );
  }
  if (query.category?.length) filters.push(inArray(statuses.category, query.category));
  if (query.priority?.length) filters.push(inArray(tasks.priority, query.priority));
  if (query.label?.length) {
    const names = query.label.map((label) => label.toLowerCase());
    filters.push(
      inArray(
        tasks.id,
        db
          .select({ id: taskLabels.taskId })
          .from(taskLabels)
          .innerJoin(labels, eq(labels.id, taskLabels.labelId))
          .where(inArray(sql`lower(${labels.name})`, names)),
      ),
    );
  }
  if (query.assignee) filters.push(assigneeFilter(query.assignee));
  if (query.q) {
    const pattern = `%${escapeLike(query.q)}%`;
    filters.push(
      or(
        ilike(tasks.title, pattern),
        ilike(tasks.description, pattern),
        ilike(sql`${boards.key} || '-' || ${tasks.number}`, pattern),
      ),
    );
  }

  const where = and(...filters);
  const direction = query.order === 'asc' ? asc : desc;
  const offset = Math.max(0, Number.parseInt(query.cursor ?? '0', 10) || 0);
  const rows = await selectTasks(db)
    .where(where)
    .orderBy(...SORT_COLUMNS[query.sort].map((column) => direction(column)), asc(tasks.id))
    .limit(query.limit)
    .offset(offset);
  const [totals] = await db
    .select({ total: count() })
    .from(tasks)
    .innerJoin(statuses, eq(statuses.id, tasks.statusId))
    .innerJoin(boards, eq(boards.id, tasks.boardId))
    .leftJoin(agents, eq(agents.id, tasks.agentId))
    .where(where);
  const total = totals?.total ?? 0;
  const end = offset + rows.length;
  return {
    items: rows.map(toSummary),
    total,
    nextCursor: end < total && rows.length ? String(end) : null,
  };
}

// --- Writing --------------------------------------------------------------

async function resolveAssignee(tx: Tx, slug: string | null) {
  if (slug === null) return { assignedToUser: false, agentId: null, name: null };
  if (slug === USER.slug) return { assignedToUser: true, agentId: null, name: USER.name };
  const agent = await findAgent(tx, slug);
  return { assignedToUser: false, agentId: agent.id, name: agent.name };
}

async function assigneeName(tx: Tx, task: TaskRow): Promise<string | null> {
  if (task.assignedToUser) return USER.name;
  if (!task.agentId) return null;
  const [agent] = await tx.select().from(agents).where(eq(agents.id, task.agentId));
  return agent?.name ?? null;
}

async function currentLabels(tx: Tx, taskId: string): Promise<string[]> {
  const rows = await tx
    .select({ name: labels.name })
    .from(taskLabels)
    .innerJoin(labels, eq(labels.id, taskLabels.labelId))
    .where(eq(taskLabels.taskId, taskId))
    .orderBy(sql`lower(${labels.name})`);
  return rows.map((row) => row.name);
}

/** Replaces the labels of a task, creating the ones the board does not have yet. */
async function setLabels(tx: Tx, boardId: string, taskId: string, names: string[]): Promise<void> {
  await tx.delete(taskLabels).where(eq(taskLabels.taskId, taskId));
  const unique = new Map(names.map((name) => [name.toLowerCase(), name]));
  if (unique.size === 0) return;
  for (const name of unique.values()) {
    const color = NEW_LABEL_COLORS[name.length % NEW_LABEL_COLORS.length]!;
    await tx.insert(labels).values({ boardId, name, color }).onConflictDoNothing();
  }
  const rows = await tx
    .select({ labelId: labels.id })
    .from(labels)
    .where(
      and(eq(labels.boardId, boardId), inArray(sql`lower(${labels.name})`, [...unique.keys()])),
    );
  await tx.insert(taskLabels).values(rows.map(({ labelId }) => ({ taskId, labelId })));
}

async function rankAtEnd(tx: Tx, boardId: string, exceptTaskId?: string): Promise<string> {
  const [last] = await tx
    .select({ rank: tasks.rank })
    .from(tasks)
    .where(and(eq(tasks.boardId, boardId), exceptTaskId ? ne(tasks.id, exceptTaskId) : undefined))
    .orderBy(desc(tasks.rank))
    .limit(1);
  return generateKeyBetween(last?.rank ?? null, null);
}

export async function createTask(
  db: Db,
  principal: Principal,
  input: z.output<typeof taskCreateSchema>,
): Promise<Task> {
  return db.transaction(async (tx) => {
    const board = await getBoard(tx, principal, input.board, 'write', { lock: true });
    if (board.archivedAt) throw conflict('board_archived', 'The board is archived');
    const all = await boardStatuses(tx, board.id);
    const status = input.status ? resolveStatus(all, input.status) : all[0]!;
    const { assignedToUser, agentId } = await resolveAssignee(tx, input.assignee);
    const number = board.lastTaskNumber + 1;
    await tx.update(boards).set({ lastTaskNumber: number }).where(eq(boards.id, board.id));
    const [task] = await tx
      .insert(tasks)
      .values({
        boardId: board.id,
        number,
        title: input.title,
        description: input.description,
        priority: input.priority,
        estimate: input.estimate,
        assignedToUser,
        agentId,
        rank: await rankAtEnd(tx, board.id),
        createdBy: principal.actor,
        ...statusPatch({ startedAt: null, doneAt: null }, status),
        statusId: status.id,
      })
      .returning();
    await setLabels(tx, board.id, task!.id, input.labels);
    await tx
      .insert(activity)
      .values({ taskId: task!.id, actor: principal.actor, action: 'created', changes: [] });
    return taskDetails(tx, task!.id);
  });
}

const PLAIN_FIELDS = ['title', 'priority', 'estimate', 'branch', 'prUrl', 'mergeStatus'] as const;

export async function updateTask(
  db: Db,
  principal: Principal,
  key: string,
  input: z.output<typeof taskUpdateSchema>,
): Promise<Task> {
  return db.transaction(async (tx) => {
    const { task, board } = await lockTask(tx, principal, key);
    if (input.version !== undefined && input.version !== task.version) {
      throw conflict('version_conflict', 'The task has changed since you loaded it');
    }
    const patch: TaskPatch = {};
    const changes: Change[] = [];
    for (const field of PLAIN_FIELDS) {
      const value = input[field];
      if (value === undefined || value === task[field]) continue;
      Object.assign(patch, { [field]: value });
      changes.push({ field, from: task[field], to: value });
    }
    // A different branch or PR invalidates what was known about the merge.
    if (
      (patch.branch !== undefined || patch.prUrl !== undefined) &&
      input.mergeStatus === undefined
    ) {
      patch.mergeStatus = 'unknown';
    }
    if (input.description !== undefined && input.description !== task.description) {
      patch.description = input.description;
      changes.push({ field: 'description' });
    }
    if (input.assignee !== undefined) {
      const next = await resolveAssignee(tx, input.assignee);
      if (next.assignedToUser !== task.assignedToUser || next.agentId !== task.agentId) {
        patch.assignedToUser = next.assignedToUser;
        patch.agentId = next.agentId;
        changes.push({ field: 'assignee', from: await assigneeName(tx, task), to: next.name });
      }
    }
    if (input.labels) {
      const before = await currentLabels(tx, task.id);
      await setLabels(tx, board.id, task.id, input.labels);
      const after = await currentLabels(tx, task.id);
      if (before.join('\n') !== after.join('\n'))
        changes.push({ field: 'labels', from: before, to: after });
    }
    let transition;
    if (input.status !== undefined) {
      const all = await boardStatuses(tx, board.id);
      const to = resolveStatus(all, input.status);
      if (to.id !== task.statusId) {
        const from = all.find((status) => status.id === task.statusId)!;
        Object.assign(patch, statusPatch(task, to));
        changes.push({ field: 'status', from: from.name, to: to.name });
        transition = { from, to };
      }
    }
    if (changes.length > 0) {
      const action = transition && changes.length === 1 ? 'moved' : 'updated';
      await applyChange(tx, principal, { board, task, action, patch, changes, transition });
    }
    return taskDetails(tx, task.id);
  });
}

export async function moveTask(
  db: Db,
  principal: Principal,
  key: string,
  input: z.output<typeof taskMoveSchema>,
): Promise<Task> {
  return db.transaction(async (tx) => {
    const found = await getTask(tx, principal, key, 'write');
    // Board first, then task: every operation takes these locks in the same order.
    const board = await lockBoard(tx, found.board.id);
    const { task } = await lockTask(tx, principal, key);
    const all = await boardStatuses(tx, board.id);
    const from = all.find((status) => status.id === task.statusId)!;
    const to = input.status ? resolveStatus(all, input.status) : from;
    const rank = await rankFor(tx, board, task, input);

    if (to.id !== from.id) {
      await applyChange(tx, principal, {
        board,
        task,
        action: 'moved',
        patch: { ...statusPatch(task, to), rank },
        changes: [{ field: 'status', from: from.name, to: to.name }],
        transition: { from, to },
      });
    } else {
      // Reordering alone is not worth an entry in the history nor a new version.
      await tx.update(tasks).set({ rank }).where(eq(tasks.id, task.id));
    }
    return taskDetails(tx, task.id);
  });
}

/**
 * Assigns the task to the caller and moves it to "in progress". The row lock makes it atomic:
 * of several agents claiming at once, one wins and the rest get a conflict.
 */
export async function claimTask(db: Db, principal: Principal, key: string): Promise<Task> {
  const { actor, agentId } = principal;
  if (actor.type !== 'user' && !agentId) {
    throw badRequest('not_an_agent', 'This API key is not linked to an agent');
  }
  return db.transaction(async (tx) => {
    const { task, board } = await lockTask(tx, principal, key);
    const all = await boardStatuses(tx, board.id);
    const from = all.find((status) => status.id === task.statusId)!;
    const mine = agentId ? task.agentId === agentId : task.assignedToUser;
    const holder = await assigneeName(tx, task);
    if (holder && !mine) {
      throw conflict('already_claimed', `The task is assigned to ${holder}`, { holder });
    }
    if (from.category === 'review' || from.category === 'done') {
      throw conflict('not_claimable', `The task is in "${from.name}"`);
    }
    const to =
      from.category === 'in_progress' ? from : all.find((s) => s.category === 'in_progress')!;
    // Repeating a claim is harmless: the agent may not have received the first answer.
    if (mine && to === from) return taskDetails(tx, task.id);

    const patch: TaskPatch = { assignedToUser: !agentId, agentId: agentId ?? null };
    const changes: Change[] = [];
    if (!mine) {
      changes.push({ field: 'assignee', from: null, to: agentId ? actor.name : USER.name });
    }
    if (to !== from) {
      Object.assign(patch, statusPatch(task, to));
      changes.push({ field: 'status', from: from.name, to: to.name });
    }
    const transition = to === from ? undefined : { from, to };
    await applyChange(tx, principal, {
      board,
      task,
      action: 'claimed',
      patch,
      changes,
      transition,
    });
    return taskDetails(tx, task.id);
  });
}

/** Gives the task back: unassigned and, if it was in progress, to the first "to do" status. */
export async function releaseTask(db: Db, principal: Principal, key: string): Promise<Task> {
  return db.transaction(async (tx) => {
    const { task, board } = await lockTask(tx, principal, key);
    const holder = await assigneeName(tx, task);
    if (principal.actor.type !== 'user' && task.agentId !== principal.agentId) {
      throw conflict('not_holder', 'Only its assignee can release the task', {
        holder: holder ?? undefined,
      });
    }
    const all = await boardStatuses(tx, board.id);
    const from = all.find((status) => status.id === task.statusId)!;
    const to = from.category === 'in_progress' ? all.find((s) => s.category === 'todo')! : from;
    if (!holder && to === from) return taskDetails(tx, task.id);
    const patch: TaskPatch = { assignedToUser: false, agentId: null };
    const changes: Change[] = [];
    if (holder) changes.push({ field: 'assignee', from: holder, to: null });
    if (to !== from) {
      Object.assign(patch, statusPatch(task, to));
      changes.push({ field: 'status', from: from.name, to: to.name });
    }
    const transition = to === from ? undefined : { from, to };
    await applyChange(tx, principal, {
      board,
      task,
      action: 'released',
      patch,
      changes,
      transition,
    });
    return taskDetails(tx, task.id);
  });
}

async function rankFor(
  tx: Tx,
  board: BoardRow,
  task: TaskRow,
  { before, after }: { before?: string; after?: string },
): Promise<string> {
  const reference = before ?? after;
  if (!reference) return rankAtEnd(tx, board.id, task.id);
  const [boardKey, number] = reference.split('-');
  const others = and(eq(tasks.boardId, board.id), ne(tasks.id, task.id));
  const [anchor] =
    boardKey === board.key
      ? await tx
          .select({ rank: tasks.rank })
          .from(tasks)
          .where(and(others, eq(tasks.number, Number(number))))
      : [];
  if (!anchor) throw badRequest('unknown_task', `"${reference}" is not another task of this board`);
  const [neighbour] = await tx
    .select({ rank: tasks.rank })
    .from(tasks)
    .where(and(others, before ? lt(tasks.rank, anchor.rank) : gt(tasks.rank, anchor.rank)))
    .orderBy(before ? desc(tasks.rank) : asc(tasks.rank))
    .limit(1);
  const other = neighbour?.rank ?? null;
  return before ? generateKeyBetween(other, anchor.rank) : generateKeyBetween(anchor.rank, other);
}

export async function deleteTask(db: Db, principal: Principal, key: string): Promise<void> {
  const { task } = await getTask(db, principal, key, 'write');
  await db.delete(tasks).where(eq(tasks.id, task.id));
}

// --- Comments and history -------------------------------------------------

const toComment = (row: typeof comments.$inferSelect): Comment => ({
  id: row.id,
  author: row.author,
  body: row.body,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt?.toISOString() ?? null,
});

export async function listComments(db: Db, principal: Principal, key: string): Promise<Comment[]> {
  const { task } = await getTask(db, principal, key, 'read');
  const rows = await db
    .select()
    .from(comments)
    .where(eq(comments.taskId, task.id))
    .orderBy(asc(comments.createdAt));
  return rows.map(toComment);
}

export async function addComment(
  db: Db,
  principal: Principal,
  key: string,
  body: string,
): Promise<Comment> {
  return db.transaction(async (tx) => {
    const { task } = await getTask(tx, principal, key, 'write');
    const [row] = await tx
      .insert(comments)
      .values({ taskId: task.id, author: principal.actor, body })
      .returning();
    await tx
      .insert(activity)
      .values({ taskId: task.id, actor: principal.actor, action: 'commented', changes: [] });
    // Counts as progress, so an agent that only comments is not flagged as stalled.
    await tx.update(tasks).set({ updatedAt: new Date() }).where(eq(tasks.id, task.id));
    return toComment(row!);
  });
}

async function ownComment(db: Db, principal: Principal, key: string, id: string) {
  const { task } = await getTask(db, principal, key, 'write');
  const [row] = await db
    .select()
    .from(comments)
    .where(and(eq(comments.id, id), eq(comments.taskId, task.id)));
  if (!row) throw notFound('Comment');
  const { actor } = principal;
  const isAuthor = row.author.type === actor.type && row.author.name === actor.name;
  if (actor.type !== 'user' && !isAuthor) throw forbidden('Only the author can change a comment');
  return row;
}

export async function editComment(
  db: Db,
  principal: Principal,
  key: string,
  id: string,
  body: string,
): Promise<Comment> {
  const row = await ownComment(db, principal, key, id);
  const updatedAt = new Date();
  await db.update(comments).set({ body, updatedAt }).where(eq(comments.id, row.id));
  return toComment({ ...row, body, updatedAt });
}

export async function deleteComment(
  db: Db,
  principal: Principal,
  key: string,
  id: string,
): Promise<void> {
  const row = await ownComment(db, principal, key, id);
  await db.delete(comments).where(eq(comments.id, row.id));
}

export async function listActivity(db: Db, principal: Principal, key: string): Promise<Activity[]> {
  const { task } = await getTask(db, principal, key, 'read');
  const rows = await db
    .select()
    .from(activity)
    .where(eq(activity.taskId, task.id))
    .orderBy(desc(activity.createdAt))
    .limit(500);
  return rows.map((row) => ({
    id: row.id,
    action: row.action,
    actor: row.actor,
    changes: row.changes.map(({ field, from = null, to = null }) => ({ field, from, to })),
    createdAt: row.createdAt.toISOString(),
  }));
}
