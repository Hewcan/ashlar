import {
  closestCorners,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import type { Announcements, DndContextProps, DragOverEvent } from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { useState } from 'react';
import { columnOf, dragAcross, dropOn } from '../../lib/order.ts';
import type { Columns } from '../../lib/order.ts';

/** Drag and drop of tasks between sorted lists, shared by the board and the backlog. */
export function useDrag({
  base,
  listName,
  onDrop,
  onDragChange,
}: {
  /** Lists as the data says; during a drag a draft takes over. */
  base: Columns;
  listName: (id: string) => string;
  onDrop: (next: Columns, key: string) => void;
  onDragChange: (dragging: boolean) => void;
}) {
  const [drag, setDrag] = useState<{ key: string; columns: Columns } | null>(null);
  const columns = drag?.columns ?? base;
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // Long press, so that swiping over a task still scrolls.
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const nameOf = (id: string | number) => listName(columnOf(columns, String(id)) ?? '');
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Has cogido la tarea ${active.id}.`,
    onDragOver: ({ active, over }) =>
      over ? `La tarea ${active.id} está sobre ${nameOf(over.id)}.` : undefined,
    onDragEnd: ({ active, over }) =>
      over
        ? `Has soltado la tarea ${active.id} en ${nameOf(over.id)}.`
        : `Has soltado la tarea ${active.id}.`,
    onDragCancel: ({ active }) => `Movimiento de ${active.id} cancelado.`,
  };

  function finish() {
    setDrag(null);
    onDragChange(false);
  }

  const contextProps: DndContextProps = {
    sensors,
    collisionDetection: closestCorners,
    accessibility: {
      announcements,
      screenReaderInstructions: {
        draggable:
          'Pulsa espacio para coger la tarea, muévela con las flechas, pulsa espacio para soltarla o Escape para cancelar.',
      },
    },
    onDragStart: ({ active }) => {
      onDragChange(true);
      setDrag({ key: String(active.id), columns: base });
    },
    onDragOver: ({ active, over }: DragOverEvent) => {
      if (!over) return;
      setDrag((current) => {
        if (!current) return current;
        const next = dragAcross(current.columns, String(active.id), String(over.id));
        return next === current.columns ? current : { ...current, columns: next };
      });
    },
    onDragEnd: ({ active, over }) => {
      const current = drag;
      finish();
      if (!current || !over) return;
      const key = String(active.id);
      const next = dropOn(current.columns, key, String(over.id));
      const column = columnOf(next, key);
      if (column && base[column]?.indexOf(key) === next[column]!.indexOf(key)) return;
      onDrop(next, key);
    },
    onDragCancel: finish,
  };

  return { columns, draggedKey: drag?.key, contextProps };
}
