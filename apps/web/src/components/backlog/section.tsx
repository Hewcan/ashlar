import type { TaskSummary } from '@ashlar/shared';
import { useDroppable } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { Section } from '../../lib/backlog.ts';
import { formatRange } from '../../lib/sprints.ts';
import { RowContent, rowClass } from './row.tsx';

export function BacklogSection({
  section,
  timezone,
  taskKeys,
  tasks,
  finished,
  onOpen,
  footer,
  children,
}: {
  section: Section;
  timezone: string;
  /** Sortable rows, in order. */
  taskKeys: string[];
  /** Every task of the section, for the totals. */
  tasks: TaskSummary[];
  finished: TaskSummary[];
  onOpen: (key: string) => void;
  footer: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(true);
  const { setNodeRef, isOver } = useDroppable({ id: section.id, disabled: !open });
  const points = tasks.reduce((sum, task) => sum + (task.estimate ?? 0), 0);
  const Chevron = open ? ChevronDown : ChevronRight;

  return (
    <section
      aria-label={section.title}
      className={`space-y-2 rounded-xl border bg-border/20 p-2 ${isOver ? 'border-accent' : 'border-border'}`}
    >
      <h2>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex min-h-9 w-full flex-wrap items-center gap-x-2 text-left"
        >
          <Chevron size={16} aria-hidden />
          <span className="font-medium">{section.title}</span>
          {section.dates && (
            <span className="text-xs text-muted">
              {section.dates.name} · {formatRange(section.dates, timezone)}
            </span>
          )}
          <span className="ml-auto text-xs text-muted">
            {tasks.length} {tasks.length === 1 ? 'tarea' : 'tareas'} · {points} pt
          </span>
        </button>
      </h2>
      {open && (
        <>
          <SortableContext items={taskKeys} strategy={verticalListSortingStrategy}>
            <ul ref={setNodeRef} className="flex min-h-10 flex-col gap-1.5">
              {children}
            </ul>
          </SortableContext>
          {finished.length > 0 && (
            <details>
              <summary className="min-h-9 cursor-pointer py-2 text-muted">
                {finished.length} {finished.length === 1 ? 'finalizada' : 'finalizadas'}
              </summary>
              <ul className="space-y-1.5">
                {finished.map((task) => (
                  <li key={task.id} className={rowClass}>
                    <RowContent task={task} onOpen={() => onOpen(task.key)} />
                  </li>
                ))}
              </ul>
            </details>
          )}
          {footer}
        </>
      )}
    </section>
  );
}
