import type { Assignee, Label, Task, TaskSummary } from '@ashlar/shared';
import { eq, sql } from 'drizzle-orm';
import type { Executor } from '../db/client.ts';
import {
  agents,
  boards,
  comments,
  labels,
  sprints,
  statuses,
  taskLabels,
  tasks,
} from '../db/schema.ts';
import { branchName } from '../lib/branch.ts';
import { notFound } from '../lib/errors.ts';

export const USER: Assignee = { type: 'user', slug: 'user', name: 'Yo' };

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
  sprint: sprints,
  labels: taskLabelList,
  commentCount,
};

export const selectTasks = (db: Executor) =>
  db
    .select(selection)
    .from(tasks)
    .innerJoin(statuses, eq(statuses.id, tasks.statusId))
    .innerJoin(boards, eq(boards.id, tasks.boardId))
    .leftJoin(agents, eq(agents.id, tasks.agentId))
    .leftJoin(sprints, eq(sprints.id, tasks.sprintId))
    .$dynamic();

type JoinedTask = Awaited<ReturnType<typeof selectTasks>>[number];

export function toSummary({
  task,
  status,
  board,
  agent,
  labels,
  commentCount,
  sprint,
}: JoinedTask): TaskSummary {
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
    sprint: sprint && { id: sprint.id, name: sprint.name, status: sprint.status },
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
