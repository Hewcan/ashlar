import type { Status, TaskSummary } from '@ashlar/shared';
import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import type { Announcements, DragEndEvent, DragOverEvent } from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { columnOf, dragAcross, dropOn, groupByStatus, moveFor } from '../../lib/order.ts';
import type { Columns } from '../../lib/order.ts';
import { cardClass, SortableCard, TaskCardContent } from './card.tsx';
import { Column } from './column.tsx';
import { useMove } from './use-move.ts';

export function Kanban({
  board,
  statuses,
  tasks,
  onDragChange,
  move,
}: {
  board: string;
  statuses: Status[];
  /** Already filtered: positions are computed against what is on screen. */
  tasks: TaskSummary[];
  onDragChange: (dragging: boolean) => void;
  move: ReturnType<typeof useMove>;
}) {
  const navigate = useNavigate();
  const [drag, setDrag] = useState<{ key: string; columns: Columns } | null>(null);
  const columns = drag?.columns ?? groupByStatus(statuses, tasks);
  const byKey = new Map(tasks.map((task) => [task.key, task]));
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // Long press, so that swiping over a card still scrolls.
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const open = (key: string) =>
    void navigate({ to: '.', search: (previous) => ({ ...previous, task: key }) });

  function submit(next: Columns, key: string) {
    const request = moveFor(next, key);
    const status = statuses.find((item) => item.id === request?.status);
    if (request && status) move.mutate({ key, move: request, status });
  }

  function finish() {
    setDrag(null);
    onDragChange(false);
  }

  function over({ active, over: target }: DragOverEvent) {
    if (!target) return;
    setDrag((current) => {
      if (!current) return current;
      const next = dragAcross(current.columns, String(active.id), String(target.id));
      return next === current.columns ? current : { ...current, columns: next };
    });
  }

  function end({ active, over: target }: DragEndEvent) {
    const current = drag;
    finish();
    if (!current || !target) return;
    const key = String(active.id);
    const next = dropOn(current.columns, key, String(target.id));
    const before = groupByStatus(statuses, tasks);
    const column = columnOf(next, key);
    if (column && before[column]?.indexOf(key) === next[column]!.indexOf(key)) return;
    submit(next, key);
  }

  function moveTo(task: TaskSummary, statusId: string, toTop: boolean) {
    const current = groupByStatus(statuses, tasks);
    const without = Object.fromEntries(
      Object.entries(current).map(([id, list]) => [id, list.filter((key) => key !== task.key)]),
    );
    const list = without[statusId] ?? [];
    submit({ ...without, [statusId]: toTop ? [task.key, ...list] : [...list, task.key] }, task.key);
  }

  const columnName = (id: string | number | undefined) => {
    const column = id === undefined ? undefined : columnOf(columns, String(id));
    return statuses.find((status) => status.id === column)?.name ?? '';
  };
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Has cogido la tarea ${active.id}.`,
    onDragOver: ({ active, over: target }) =>
      target ? `La tarea ${active.id} está sobre ${columnName(target.id)}.` : undefined,
    onDragEnd: ({ active, over: target }) =>
      target
        ? `Has soltado la tarea ${active.id} en ${columnName(target.id)}.`
        : `Has soltado la tarea ${active.id}.`,
    onDragCancel: ({ active }) => `Movimiento de ${active.id} cancelado.`,
  };

  const dragged = drag ? byKey.get(drag.key) : undefined;
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable:
            'Pulsa espacio para coger la tarea, muévela con las flechas, pulsa espacio para soltarla o Escape para cancelar.',
        },
      }}
      onDragStart={({ active }) => {
        onDragChange(true);
        setDrag({ key: String(active.id), columns: groupByStatus(statuses, tasks) });
      }}
      onDragOver={over}
      onDragEnd={end}
      onDragCancel={finish}
    >
      {/* Snapping fights the auto-scroll while dragging. */}
      <div className={`flex items-start gap-3 overflow-x-auto pb-4 ${drag ? '' : 'snap-x'}`}>
        {statuses.map((status) => (
          <Column key={status.id} board={board} status={status} taskKeys={columns[status.id] ?? []}>
            {columns[status.id]?.map((key) => {
              const task = byKey.get(key);
              return (
                task && (
                  <SortableCard
                    key={key}
                    task={task}
                    statuses={statuses}
                    onOpen={() => open(key)}
                    onMove={(statusId, toTop) => moveTo(task, statusId, toTop)}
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
