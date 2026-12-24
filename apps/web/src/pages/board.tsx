import { useIsMutating, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { Kanban } from '../components/board/kanban.tsx';
import { moveKey, useMove } from '../components/board/use-move.ts';
import { Button, ErrorText, Input, Select } from '../components/ui.tsx';
import { errorMessage } from '../lib/api.ts';
import { matches } from '../lib/order.ts';
import type { Filters } from '../lib/order.ts';
import { boardQuery, POLL_MS, tasksQuery } from '../lib/queries.ts';

export function BoardPage() {
  const { key } = useParams({ from: '/shell/b/$key' });
  return <BoardView key={key} boardKey={key} />;
}

function BoardView({ boardKey }: { boardKey: string }) {
  const queryClient = useQueryClient();
  const [dragging, setDragging] = useState(false);
  const [filters, setFilters] = useState<Filters>({ text: '', label: '', assignee: '' });
  const move = useMove(boardKey);
  const moving = useIsMutating({ mutationKey: moveKey(boardKey) }) > 0;
  const board = useQuery(boardQuery(boardKey));
  // Agents move tasks on their own. Polling stops while the tab is hidden.
  const paused = dragging || moving;
  const tasks = useQuery({
    ...tasksQuery(boardKey),
    refetchInterval: paused ? false : POLL_MS,
    refetchOnWindowFocus: !paused,
    refetchOnReconnect: !paused,
  });

  const error = board.error ?? tasks.error;
  if (!board.data || !tasks.data) {
    return (
      <main className="p-4 sm:p-6">
        {error ? (
          <ErrorText>{errorMessage(error)}</ErrorText>
        ) : (
          <p className="text-muted">Cargando…</p>
        )}
      </main>
    );
  }

  const assignees = new Map(
    tasks.data.flatMap((task) =>
      task.assignee ? [[task.assignee.slug, task.assignee.name] as const] : [],
    ),
  );
  const set = (change: Partial<Filters>) => setFilters((current) => ({ ...current, ...change }));

  return (
    <main className="space-y-3 p-3 sm:p-4">
      <h1 className="text-xl font-medium break-words">{board.data.name}</h1>
      <search className="flex flex-wrap gap-2">
        <Input
          type="search"
          aria-label="Filtrar por texto"
          placeholder="Filtrar…"
          className="sm:!w-56"
          value={filters.text}
          onChange={(event) => set({ text: event.target.value })}
        />
        <Select
          aria-label="Filtrar por etiqueta"
          className="!w-auto"
          value={filters.label}
          onChange={(event) => set({ label: event.target.value })}
        >
          <option value="">Todas las etiquetas</option>
          {board.data.labels.map((label) => (
            <option key={label.id}>{label.name}</option>
          ))}
        </Select>
        <Select
          aria-label="Filtrar por responsable"
          className="!w-auto"
          value={filters.assignee}
          onChange={(event) => set({ assignee: event.target.value })}
        >
          <option value="">Cualquier responsable</option>
          <option value="none">Sin responsable</option>
          {[...assignees].map(([slug, name]) => (
            <option key={slug} value={slug}>
              {name}
            </option>
          ))}
        </Select>
      </search>
      {move.error && (
        <div role="alert" className="flex items-center gap-2 text-danger">
          <p>No se ha podido mover la tarea. {errorMessage(move.error)}</p>
          <Button variant="ghost" onClick={() => move.reset()}>
            Cerrar
          </Button>
        </div>
      )}
      <ErrorText>{tasks.error && errorMessage(tasks.error)}</ErrorText>
      <Kanban
        board={boardKey}
        statuses={board.data.statuses}
        tasks={tasks.data.filter((task) => matches(task, filters))}
        move={move}
        onDragChange={(next) => {
          setDragging(next);
          // A request already in flight must not land in the middle of a drag.
          if (next) void queryClient.cancelQueries({ queryKey: tasksQuery(boardKey).queryKey });
        }}
      />
    </main>
  );
}
