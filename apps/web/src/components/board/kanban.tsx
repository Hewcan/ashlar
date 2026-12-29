import type { Sprint, Status, TaskSummary } from '@ashlar/shared';
import { DndContext, DragOverlay, TraversalOrder } from '@dnd-kit/core';
import { useNavigate } from '@tanstack/react-router';
import type { ComponentProps } from 'react';
import { columnOf, groupByStatus, positionIn, sendTo } from '../../lib/order.ts';
import type { Columns } from '../../lib/order.ts';
import { patchForStatus } from '../../lib/sprints.ts';
import { cardClass, SortableCard, TaskCardContent } from './card.tsx';
import { Column } from './column.tsx';
import { useDrag } from './use-drag.ts';
import type { useMove } from './use-move.ts';

export function Kanban({
  board,
  statuses,
  tasks,
  create,
  onDragChange,
  move,
  sprint,
}: {
  board: string;
  statuses: Status[];
  /** Already filtered: positions are computed against what is on screen. */
  tasks: TaskSummary[];
  create: ComponentProps<typeof Column>['create'];
  onDragChange: (dragging: boolean) => void;
  move: ReturnType<typeof useMove>;
  /** Null when the board has sprints turned off. */
  sprint: { active: Sprint | undefined } | null;
}) {
  const navigate = useNavigate();
  const byKey = new Map(tasks.map((task) => [task.key, task]));
  const statusName = (id: string) => statuses.find((status) => status.id === id)?.name ?? '';

  const open = (key: string) =>
    void navigate({ to: '.', search: (previous) => ({ ...previous, task: key }) });

  function submit(next: Columns, key: string) {
    const id = columnOf(next, key);
    const status = statuses.find((item) => item.id === id);
    const task = byKey.get(key);
    if (!status || !task) return;
    move.mutate({
      key,
      move: { status: status.id, ...positionIn(next[status.id]!, key) },
      patch: patchForStatus(task, status, sprint),
    });
  }

  const { columns, draggedKey, contextProps } = useDrag({
    base: groupByStatus(statuses, tasks),
    listName: statusName,
    onDrop: submit,
    onDragChange,
  });
  const dragged = draggedKey ? byKey.get(draggedKey) : undefined;

  return (
    // The column scrolls before the board: the pointer may be close to the edges of both.
    <DndContext {...contextProps} autoScroll={{ order: TraversalOrder.ReversedTreeOrder }}>
      {/* Snapping fights the auto-scroll while dragging. */}
      <div
        className={`flex min-h-64 flex-1 items-start gap-3 overflow-x-auto pb-4 ${draggedKey ? '' : 'snap-x'}`}
      >
        {statuses.map((status) => (
          <Column
            key={status.id}
            board={board}
            status={status}
            taskKeys={columns[status.id] ?? []}
            create={create}
          >
            {columns[status.id]?.map((key) => {
              const task = byKey.get(key);
              return (
                task && (
                  <SortableCard
                    key={key}
                    task={task}
                    statuses={statuses}
                    onOpen={() => open(key)}
                    onMove={(statusId, toTop) => submit(sendTo(columns, key, statusId, toTop), key)}
                  />
                )
              );
            })}
          </Column>
        ))}
      </div>
      <DragOverlay>
        {dragged && (
          <div className={`${cardClass} shadow-lg`}>
            <TaskCardContent task={dragged} />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
