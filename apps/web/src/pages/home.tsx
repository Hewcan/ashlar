import type { BoardSummary } from '@ashlar/shared';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { NewBoardDialog } from '../components/new-board-dialog.tsx';
import { Button, ErrorText } from '../components/ui.tsx';
import { errorMessage } from '../lib/api.ts';
import { boardsQuery } from '../lib/queries.ts';

function BoardCards({ boards }: { boards: BoardSummary[] }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {boards.map((board) => (
        <li key={board.id}>
          <Link
            to="/b/$key"
            params={{ key: board.key }}
            className="block h-full space-y-2 rounded-xl border border-border bg-surface p-4 hover:border-accent"
          >
            <span className="flex items-baseline gap-2">
              <span className="min-w-0 truncate font-medium">{board.name}</span>
              <span className="ml-auto text-xs text-muted">{board.key}</span>
            </span>
            <span className="block text-muted">{board.agent?.name ?? 'Sin agente'}</span>
            <span className="block">
              {board.openTasks} {board.openTasks === 1 ? 'tarea abierta' : 'tareas abiertas'}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function HomePage() {
  const boards = useQuery(boardsQuery);
  const [creating, setCreating] = useState(false);
  const active = boards.data?.filter((board) => !board.archived) ?? [];
  const archived = boards.data?.filter((board) => board.archived) ?? [];
  const newButton = (
    <Button variant="primary" onClick={() => setCreating(true)}>
      <Plus size={18} aria-hidden /> Nuevo tablero
    </Button>
  );

  return (
    <main className="space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-xl font-medium">Tableros</h1>
        {active.length > 0 && newButton}
      </div>
      <ErrorText>{boards.error && errorMessage(boards.error)}</ErrorText>
      {boards.isPending && <p className="text-muted">Cargando…</p>}
      {boards.data && active.length === 0 && (
        <div className="space-y-3 rounded-xl border border-dashed border-border p-8 text-center">
          <p className="text-muted">Todavía no hay tableros.</p>
          {newButton}
        </div>
      )}
      <BoardCards boards={active} />
      {archived.length > 0 && (
        <details>
          <summary className="min-h-9 cursor-pointer py-2 text-muted">
            Archivados ({archived.length})
          </summary>
          <BoardCards boards={archived} />
        </details>
      )}
      {creating && <NewBoardDialog onClose={() => setCreating(false)} />}
    </main>
  );
}
