import { useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { Kanban } from '../components/board/kanban.tsx';
import { useBoardTasks } from '../components/board/use-move.ts';
import { MoveError } from '../components/board/controls.tsx';
import { Button, ErrorText, Input, Select } from '../components/ui.tsx';
import { errorMessage } from '../lib/api.ts';
import { matches } from '../lib/order.ts';
import type { Filters } from '../lib/order.ts';
import { boardQuery, sprintsQuery } from '../lib/queries.ts';
import { formatRange, inCurrentScope } from '../lib/sprints.ts';

const toggle = 'aria-pressed:border-accent aria-pressed:font-medium';

export function BoardPage() {
  const { key } = useParams({ from: '/shell/b/$key' });
  return <BoardView key={key} boardKey={key} />;
}

function BoardView({ boardKey }: { boardKey: string }) {
  const [filters, setFilters] = useState<Filters>({ text: '', label: '', assignee: '' });
  const [everything, setEverything] = useState(false);
  const board = useQuery(boardQuery(boardKey));
  const { tasks, move, onDragChange } = useBoardTasks(boardKey);
  const enabled = board.data?.sprintsEnabled ?? false;
  const sprints = useQuery({ ...sprintsQuery(boardKey), enabled, refetchInterval: 60_000 });
  const active = sprints.data?.find((sprint) => sprint.status === 'active');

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
      {enabled && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <fieldset className="flex gap-1">
            <legend className="sr-only">Tareas mostradas</legend>
            <Button
              aria-pressed={!everything}
              className={toggle}
              onClick={() => setEverything(false)}
            >
              Sprint activo
            </Button>
            <Button
              aria-pressed={everything}
              className={toggle}
              onClick={() => setEverything(true)}
            >
              Todas
            </Button>
          </fieldset>
          {active && (
            <p className="text-muted">
              {active.name} · {formatRange(active, board.data.timezone)}
            </p>
          )}
        </div>
      )}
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
      <MoveError move={move} />
      <ErrorText>{tasks.error && errorMessage(tasks.error)}</ErrorText>
      <Kanban
        board={boardKey}
        statuses={board.data.statuses}
        tasks={tasks.data.filter(
          (task) => matches(task, filters) && (!enabled || everything || inCurrentScope(task)),
        )}
        move={move}
        sprint={enabled ? { active } : null}
        onDragChange={onDragChange}
      />
    </main>
  );
}
