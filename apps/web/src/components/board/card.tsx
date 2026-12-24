import type { Status, TaskSummary } from '@ashlar/shared';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ArrowRightLeft,
  Clock,
  GitBranch,
  GitMerge,
  GitPullRequest,
  GripVertical,
  MessageSquare,
} from 'lucide-react';
import type { DOMAttributes, ReactNode } from 'react';
import { isStale } from '../../lib/order.ts';
import { PriorityIcon } from '../icons.tsx';

function GitMark({ task }: { task: TaskSummary }) {
  if (!task.branch && !task.prUrl) return null;
  const [Icon, label] =
    task.mergeStatus === 'merged'
      ? [GitMerge, 'Fusionada']
      : task.prUrl
        ? [GitPullRequest, 'Con PR']
        : [GitBranch, 'Con rama'];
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
        <ul aria-label="Etiquetas" className="flex flex-wrap gap-1">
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
        {task.estimate !== null && <span title="Estimación">{task.estimate} pt</span>}
        <GitMark task={task} />
        {task.commentCount > 0 && (
          <span className="inline-flex items-center gap-1">
            <MessageSquare size={14} aria-hidden />
            {task.commentCount}
            <span className="sr-only"> comentarios</span>
          </span>
        )}
        {isStale(task) && (
          <span
            title="Sin cambios desde hace más de 24 horas"
            className="inline-flex items-center gap-1 rounded-full border border-danger/40 px-2 text-danger"
          >
            <Clock size={12} aria-hidden /> Parada
          </span>
        )}
        {task.assignee && <span className="ml-auto truncate">{task.assignee.name}</span>}
      </div>
    </>
  );
}

export const cardClass =
  'space-y-1.5 rounded-lg border border-border bg-surface px-2.5 pt-0.5 pb-2.5';

const iconButton = 'grid size-9 place-items-center rounded-lg hover:bg-border/40';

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
  // The whole card drags with mouse and touch; the keyboard uses the handle.
  const { onKeyDown, ...pointer } = (listeners ?? {}) as DOMAttributes<HTMLElement>;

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
            <span className={`${iconButton} relative focus-within:outline-2 outline-accent`}>
              <ArrowRightLeft size={14} aria-hidden />
              <select
                aria-label={`Mover ${task.key} a…`}
                title="Mover a…"
                value=""
                onChange={(event) => {
                  const value = event.target.value;
                  onMove(value === 'top' ? task.status.id : value, value === 'top');
                }}
                // Keeps the menu from starting a drag.
                onMouseDown={(event) => event.stopPropagation()}
                onTouchStart={(event) => event.stopPropagation()}
                className="absolute inset-0 cursor-pointer opacity-0"
              >
                <option value="" disabled>
                  Mover a…
                </option>
                <option value="top">Principio de la columna</option>
                {statuses
                  .filter((status) => status.id !== task.status.id)
                  .map((status) => (
                    <option key={status.id} value={status.id}>
                      {status.name}
                    </option>
                  ))}
              </select>
            </span>
            <button
              type="button"
              ref={setActivatorNodeRef}
              {...attributes}
              onKeyDown={onKeyDown}
              aria-label={`Arrastrar ${task.key}`}
              className={`${iconButton} cursor-grab`}
            >
              <GripVertical size={14} aria-hidden />
            </button>
          </>
        }
      />
    </li>
  );
}
