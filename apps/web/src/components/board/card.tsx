import type { Status, TaskSummary } from '@ashlar/shared';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Clock, GitBranch, GitMerge, GitPullRequest, MessageSquare } from 'lucide-react';
import type { ReactNode } from 'react';
import { t } from '../../lib/i18n.ts';
import { isStale } from '../../lib/order.ts';
import { PriorityIcon } from '../icons.tsx';
import { DragHandle, MoveMenu, splitListeners } from './controls.tsx';

function GitMark({ task }: { task: TaskSummary }) {
  if (!task.branch && !task.prUrl) return null;
  const [Icon, label] =
    task.mergeStatus === 'merged'
      ? [GitMerge, t.mergeStatuses.merged]
      : task.prUrl
        ? [GitPullRequest, t.board.withPr]
        : [GitBranch, t.board.withBranch];
  return (
    <span title={label}>
      <Icon size={14} aria-hidden />
      <span className="sr-only">{label}</span>
    </span>
  );
}

export function TaskCardContent({
  task,
  onOpen,
  actions,
}: {
  task: TaskSummary;
  onOpen?: () => void;
  actions?: ReactNode;
}) {
  return (
    <>
      <div className="flex items-center gap-1 text-xs text-muted">
        <span className="mr-auto">{task.key}</span>
        {actions}
      </div>
      <button type="button" onClick={onOpen} className="block min-h-9 w-full text-left break-words">
        {task.title}
      </button>
      {task.labels.length > 0 && (
        <ul aria-label={t.common.labels} className="flex flex-wrap gap-1">
          {task.labels.map((label) => (
            <li
              key={label.id}
              className="inline-flex items-center gap-1 rounded-full border border-border px-2 text-xs"
            >
              <span className="size-2 rounded-full" style={{ background: label.color }} />
              {label.name}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <PriorityIcon priority={task.priority} />
        {task.estimate !== null && (
          <span title={t.common.estimate}>{t.common.points(task.estimate)}</span>
        )}
        <GitMark task={task} />
        {task.commentCount > 0 && (
          <span className="inline-flex items-center gap-1">
            <MessageSquare size={14} aria-hidden />
            {task.commentCount}
            <span className="sr-only"> {t.board.comments}</span>
          </span>
        )}
        {isStale(task) && (
          <span
            title={t.board.staleHint}
            className="inline-flex items-center gap-1 rounded-full border border-danger/40 px-2 text-danger"
          >
            <Clock size={12} aria-hidden /> {t.board.stale}
          </span>
        )}
        {task.assignee && <span className="ml-auto truncate">{task.assignee.name}</span>}
      </div>
    </>
  );
}

export const cardClass =
  'space-y-1.5 rounded-lg border border-border bg-surface px-2.5 pt-0.5 pb-2.5';

export function SortableCard({
  task,
  statuses,
  onOpen,
  onMove,
}: {
  task: TaskSummary;
  statuses: Status[];
  onOpen: () => void;
  onMove: (statusId: string, toTop: boolean) => void;
}) {
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: task.key });
  const { onKeyDown, pointer } = splitListeners(listeners);

  return (
    <li
      ref={setNodeRef}
      {...pointer}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`${cardClass} select-none [-webkit-touch-callout:none] ${isDragging ? 'opacity-40' : ''}`}
    >
      <TaskCardContent
        task={task}
        onOpen={onOpen}
        actions={
          <>
            <MoveMenu
              taskKey={task.key}
              options={[
                ['top', t.board.topOfColumn],
                ...statuses
                  .filter((status) => status.id !== task.status.id)
                  .map((status) => [status.id, status.name] as const),
              ]}
              onSelect={(value) =>
                onMove(value === 'top' ? task.status.id : value, value === 'top')
              }
            />
            <DragHandle
              taskKey={task.key}
              ref={setActivatorNodeRef}
              attributes={attributes}
              onKeyDown={onKeyDown}
            />
          </>
        }
      />
    </li>
  );
}
