import { PRIORITIES } from '@ashlar/shared';
import type { Agent, Board, Priority, TaskSummary, TaskUpdate } from '@ashlar/shared';
import { t } from '../../lib/i18n.ts';
import { PriorityIcon, StatusIcon } from '../icons.tsx';
import { Select } from '../ui.tsx';

export interface RowProps {
  task: TaskSummary;
  board: Board;
  agents: Agent[];
  /** Values being saved, shown until the server answers. */
  pending: TaskUpdate | undefined;
  onUpdate: (changes: TaskUpdate) => void;
  onOpen: () => void;
}

const selectClass = '!w-auto max-w-40';

export function StatusSelect({ task, board, pending, onUpdate }: RowProps) {
  return (
    <span className="flex items-center gap-1">
      <StatusIcon category={task.status.category} color={task.status.color} />
      <Select
        aria-label={t.list.statusOf(task.key)}
        className={selectClass}
        disabled={!!pending}
        value={pending?.status ?? task.status.id}
        onChange={(event) => onUpdate({ status: event.target.value })}
      >
        {board.statuses.map((status) => (
          <option key={status.id} value={status.id}>
            {status.name}
          </option>
        ))}
      </Select>
    </span>
  );
}

export function PrioritySelect({ task, pending, onUpdate }: RowProps) {
  return (
    <span className="flex items-center gap-1">
      <PriorityIcon priority={task.priority} />
      <Select
        aria-label={t.list.priorityOf(task.key)}
        className={selectClass}
        disabled={!!pending}
        value={pending?.priority ?? task.priority}
        onChange={(event) => onUpdate({ priority: event.target.value as Priority })}
      >
        {PRIORITIES.map((priority) => (
          <option key={priority} value={priority}>
            {t.priorities[priority]}
          </option>
        ))}
      </Select>
    </span>
  );
}

export function AssigneeSelect({ task, agents, pending, onUpdate }: RowProps) {
  const value = pending?.assignee === undefined ? task.assignee?.slug : pending.assignee;
  return (
    <Select
      aria-label={t.list.assigneeOf(task.key)}
      className={selectClass}
      disabled={!!pending}
      value={value ?? ''}
      onChange={(event) => onUpdate({ assignee: event.target.value || null })}
    >
      <option value="">{t.common.unassigned}</option>
      <option value="user">
        {task.assignee?.type === 'user' ? task.assignee.name : t.common.me}
      </option>
      {agents.map((agent) => (
        <option key={agent.id} value={agent.slug}>
          {agent.name}
        </option>
      ))}
    </Select>
  );
}
