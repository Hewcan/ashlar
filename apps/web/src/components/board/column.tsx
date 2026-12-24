import type { Status } from '@ashlar/shared';
import { useDroppable } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { Plus } from 'lucide-react';
import type { FormEvent, ReactNode } from 'react';
import { errorMessage } from '../../lib/api.ts';
import { keys, useApiMutation } from '../../lib/queries.ts';
import { StatusIcon } from '../icons.tsx';
import { Button, ErrorText, Input } from '../ui.tsx';

function QuickCreate({ board, status }: { board: string; status: Status }) {
  const create = useApiMutation([keys.tasks(board), keys.boards]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const title = String(new FormData(form).get('title')).trim();
    if (!title || create.isPending) return;
    create.mutate(
      { path: '/tasks', method: 'POST', body: { board, title, status: status.id } },
      { onSuccess: () => form.reset() },
    );
  }

  return (
    <form onSubmit={submit} className="space-y-1">
      <div className="flex gap-1">
        <Input
          name="title"
          maxLength={250}
          placeholder="Nueva tarea…"
          aria-label={`Nueva tarea en ${status.name}`}
        />
        <Button
          type="submit"
          aria-label={`Crear tarea en ${status.name}`}
          disabled={create.isPending}
        >
          <Plus size={16} aria-hidden />
        </Button>
      </div>
      <ErrorText>{create.error && errorMessage(create.error)}</ErrorText>
    </form>
  );
}

export function Column({
  board,
  status,
  taskKeys,
  children,
}: {
  board: string;
  status: Status;
  taskKeys: string[];
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status.id });
  return (
    <section
      aria-label={status.name}
      className={`flex w-[82vw] max-w-72 shrink-0 snap-start flex-col gap-2 rounded-xl border bg-border/20 p-2 sm:w-56 sm:max-w-96 sm:grow ${isOver ? 'border-accent' : 'border-border'}`}
    >
      <h2 className="flex items-center gap-2 px-1 font-medium">
        <StatusIcon category={status.category} color={status.color} />
        <span className="truncate">{status.name}</span>
        <span className="ml-auto text-muted">{taskKeys.length}</span>
      </h2>
      <SortableContext items={taskKeys} strategy={verticalListSortingStrategy}>
        <ul ref={setNodeRef} className="flex min-h-16 flex-1 flex-col gap-2">
          {children}
        </ul>
      </SortableContext>
      <QuickCreate board={board} status={status} />
    </section>
  );
}
