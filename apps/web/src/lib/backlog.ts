import type { Sprint, Status, TaskMove, TaskSummary } from '@ashlar/shared';
import { t } from './i18n.ts';
import { columnOf, positionIn } from './order.ts';
import type { Columns } from './order.ts';
import { patchForSprint, patchForStatus } from './sprints.ts';
import type { Patch } from './sprints.ts';

export interface Section {
  id: string;
  title: string;
  /** Set for sprint sections. A missing sprint keeps "active" or "next" as its id. */
  sprint: { id: string; name: string; status: Sprint['status'] } | null;
  dates?: Sprint;
}

export function sectionsFor(enabled: boolean, sprints: readonly Sprint[]): Section[] {
  const backlog: Section = { id: 'backlog', title: t.common.backlog, sprint: null };
  if (!enabled) return [{ id: 'open', title: t.backlog.otherOpen, sprint: null }, backlog];
  const section = (status: Sprint['status'], fallback: string, title: string): Section => {
    const found = sprints.find((sprint) => sprint.status === status);
    const sprint = found ?? { id: fallback, name: '', status };
    return { id: sprint.id, title, sprint, ...(found ? { dates: found } : {}) };
  };
  return [
    section('active', 'active', t.common.activeSprint),
    section('planned', 'next', t.common.nextSprint),
    backlog,
  ];
}

/** Undefined for tasks the backlog does not list, such as those of closed sprints. */
export function sectionOf(task: TaskSummary, enabled: boolean): string | undefined {
  const { category } = task.status;
  if (enabled) {
    if (task.sprint) return task.sprint.id;
    return category === 'done' ? undefined : 'backlog';
  }
  if (category === 'done') return undefined;
  return category === 'backlog' ? 'backlog' : 'open';
}

/** Request and optimistic result for the place a task has in the dropped lists. */
export function backlogMove(
  columns: Columns,
  task: TaskSummary,
  sections: readonly Section[],
  statuses: readonly Status[],
  enabled: boolean,
): { key: string; move: TaskMove; patch: Patch } | null {
  const id = columnOf(columns, task.key);
  const section = sections.find((item) => item.id === id);
  if (!section) return null;
  const { key } = task;
  const position = positionIn(columns[section.id]!, key);
  const stays = sectionOf(task, enabled) === section.id;
  const unchanged = { status: task.status, sprint: task.sprint };

  if (enabled) {
    if (stays) return { key, move: position, patch: unchanged };
    return {
      key,
      move: { sprint: section.sprint?.id ?? null, ...position },
      patch: patchForSprint(task, section.sprint, statuses),
    };
  }
  // Without sprints, changing section means changing status.
  const category = section.id === 'backlog' ? 'backlog' : 'todo';
  const status = statuses.find((item) => item.category === category);
  if (stays || !status) return stays ? { key, move: position, patch: unchanged } : null;
  return {
    key,
    move: { status: status.id, ...position },
    patch: patchForStatus(task, status, null),
  };
}
