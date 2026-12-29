import type { Sprint, Status, TaskSummary } from '@ashlar/shared';
import { language } from './i18n.ts';

export type SprintRef = NonNullable<TaskSummary['sprint']>;
export type Patch = Pick<TaskSummary, 'status' | 'sprint'>;

const toRef = ({ id, name, category, color }: Status) => ({ id, name, category, color });
const toSprintRef = ({ id, name, status }: SprintRef): SprintRef => ({ id, name, status });

/**
 * What the server will do to a task moved to `status`: with sprints on, a task is in a
 * backlog status if and only if it has no sprint.
 */
export function patchForStatus(
  task: TaskSummary,
  status: Status,
  sprints: { active: Sprint | undefined } | null,
): Patch {
  if (!sprints) return { status: toRef(status), sprint: task.sprint };
  const active: SprintRef = sprints.active
    ? toSprintRef(sprints.active)
    : { id: 'active', name: '', status: 'active' };
  return {
    status: toRef(status),
    sprint: status.category === 'backlog' ? null : (task.sprint ?? active),
  };
}

/** Same rule, seen from the sprint side. */
export function patchForSprint(
  task: TaskSummary,
  sprint: SprintRef | null,
  statuses: readonly Status[],
): Patch {
  const entering = sprint && task.status.category === 'backlog';
  const category = !sprint ? 'backlog' : entering ? 'todo' : null;
  const status = statuses.find((item) => item.category === category);
  return {
    status: status && task.status.category !== category ? toRef(status) : task.status,
    sprint: sprint && toSprintRef(sprint),
  };
}

/** Default scope of the board: the active sprint and the backlog. */
export const inCurrentScope = (task: TaskSummary) =>
  task.sprint?.status === 'active' || task.status.category === 'backlog';

export function formatRange({ startsAt, endsAt }: Sprint, timeZone: string): string {
  const format = new Intl.DateTimeFormat(language, { day: 'numeric', month: 'short', timeZone });
  return `${format.format(new Date(startsAt))} – ${format.format(new Date(endsAt))}`;
}
