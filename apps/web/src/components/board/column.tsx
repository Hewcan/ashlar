import type { Status } from '@ashlar/shared';
import { useDroppable } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import type { ComponentProps, ReactNode } from 'react';
import { StatusIcon } from '../icons.tsx';
import { QuickCreate } from './quick-create.tsx';

export function Column({
  board,
  status,
  taskKeys,
  create,
  children,
}: {
  board: string;
  status: Status;
  taskKeys: string[];
  /** What the filters say about new tasks. */
  create: Pick<ComponentProps<typeof QuickCreate>, 'values' | 'visible'>;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status.id });
  return (
    <section
      aria-label={status.name}
      className={`flex max-h-full w-[82vw] max-w-72 shrink-0 snap-start flex-col gap-2 rounded-xl border bg-border/20 p-2 sm:w-56 sm:max-w-96 sm:grow ${isOver ? 'border-accent' : 'border-border'}`}
    >
      <h2 className="flex items-center gap-2 px-1 font-medium">
        <StatusIcon category={status.category} color={status.color} />
        <span className="truncate">{status.name}</span>
        <span className="ml-auto text-muted">{taskKeys.length}</span>
      </h2>
      <SortableContext items={taskKeys} strategy={verticalListSortingStrategy}>
        {/* Outside the list: dnd-kit only auto-scrolls the ancestors of what is under the pointer.
            Relative: otherwise the sr-only texts of the hidden cards make the page scroll.
            The padding, offset by the margin, leaves room for the focus outlines. */}
        <div className="relative -m-1 min-h-16 flex-1 overflow-x-hidden overflow-y-auto p-1 [scrollbar-color:var(--text-muted)_transparent] [scrollbar-width:thin]">
          <ul ref={setNodeRef} className="flex min-h-16 flex-col gap-2">
            {children}
          </ul>
        </div>
      </SortableContext>
      <QuickCreate
        {...create}
        board={board}
        where={status.name}
        values={{ ...create.values, status: status.id }}
      />
    </section>
  );
}
