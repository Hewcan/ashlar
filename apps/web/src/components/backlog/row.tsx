import type { TaskSummary } from '@ashlar/shared';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { t } from '../../lib/i18n.ts';
import { DragHandle, MoveMenu, splitListeners } from '../board/controls.tsx';
import { PriorityIcon, StatusIcon } from '../icons.tsx';

export function RowContent({ task, onOpen }: { task: TaskSummary; onOpen?: () => void }) {
  return (
    <>
      <StatusIcon category={task.status.category} color={task.status.color} />
      <span className="sr-only">{task.status.name}</span>
      <button type="button" onClick={onOpen} className="min-h-9 min-w-0 flex-1 text-left">
        <span className="mr-2 text-xs text-muted">{task.key}</span>
        <span className="break-words">{task.title}</span>
      </button>
      <PriorityIcon priority={task.priority} />
      {task.estimate !== null && (
        <span className="text-xs text-muted">{t.common.points(task.estimate)}</span>
      )}
      {task.assignee && (
        <span className="hidden max-w-32 truncate text-xs text-muted sm:inline">
          {task.assignee.name}
        </span>
      )}
    </>
  );
}

export const rowClass =
  'flex items-center gap-2 rounded-lg border border-border bg-surface py-0.5 pr-1 pl-2.5';

export function SortableRow({
  task,
  targets,
  onOpen,
  onMove,
}: {
  task: TaskSummary;
  targets: (readonly [string, string])[];
  onOpen: () => void;
  onMove: (value: string) => void;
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
      className={`${rowClass} select-none [-webkit-touch-callout:none] ${isDragging ? 'opacity-40' : ''}`}
    >
      <RowContent task={task} onOpen={onOpen} />
      <span className="flex">
        <MoveMenu taskKey={task.key} options={targets} onSelect={onMove} />
        <DragHandle
          taskKey={task.key}
          ref={setActivatorNodeRef}
          attributes={attributes}
          onKeyDown={onKeyDown}
        />
      </span>
    </li>
  );
}
