import type { CleanupItem } from '@ashlar/shared';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { Ban, CircleHelp, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { ResultDialog } from '../components/branches/result-dialog.tsx';
import { Button, ErrorText } from '../components/ui.tsx';
import { errorMessage } from '../lib/api.ts';
import { ACTION_LABELS, REASON_LABELS } from '../lib/cleanup.ts';
import { boardQuery, cleanupDueQuery, cleanupResultsQuery } from '../lib/queries.ts';
import { actorText, formatDate, MERGE_LABELS, OUTCOME_LABELS } from '../lib/text.ts';

const ACTION_ICONS = { delete: Trash2, verify: CircleHelp, report_only: Ban };

const cardClass = 'space-y-1 rounded-xl border border-border bg-surface p-3';

function TaskLink({ task }: { task: string }) {
  return (
    <Link
      to="."
      search={(previous) => ({ ...previous, task })}
      className="inline-flex min-h-9 items-center text-accent-text underline"
    >
      {task}
    </Link>
  );
}

function DueItem({ item, onRecord }: { item: CleanupItem; onRecord: () => void }) {
  const Icon = ACTION_ICONS[item.action];
  return (
    <li className={cardClass}>
      <p className="flex flex-wrap items-center gap-x-2">
        <TaskLink task={item.task} />
        <span className="min-w-0 break-words">{item.title}</span>
      </p>
      <p className="break-all">
        <code>{item.branch}</code>
      </p>
      <p className="text-xs text-muted">
        Finalizada el {formatDate(item.doneAt)} · {MERGE_LABELS[item.mergeStatus]}
      </p>
      <p className="flex flex-wrap items-center gap-x-2">
        <span className="inline-flex items-center gap-1 font-medium">
          <Icon
            size={16}
            aria-hidden
            className={item.action === 'report_only' ? 'text-danger' : 'text-muted'}
          />
          {ACTION_LABELS[item.action]}
        </span>
        <span className="text-muted">{REASON_LABELS[item.reason]}</span>
      </p>
      <Button onClick={onRecord}>
        Registrar resultado<span className="sr-only"> de {item.task}</span>
      </Button>
    </li>
  );
}

export function BranchesPage() {
  const { key } = useParams({ from: '/shell/b/$key/ramas' });
  return <BranchesView key={key} boardKey={key} />;
}

function BranchesView({ boardKey }: { boardKey: string }) {
  const board = useQuery(boardQuery(boardKey));
  const due = useQuery({ ...cleanupDueQuery(boardKey), refetchInterval: 30_000 });
  const results = useQuery({ ...cleanupResultsQuery(boardKey), refetchInterval: 30_000 });
  const [recording, setRecording] = useState<CleanupItem | null>(null);
  const error = board.error ?? due.error ?? results.error;

  return (
    <main className="max-w-3xl space-y-6 p-4 sm:p-6">
      <div className="space-y-2">
        <h1 className="text-xl font-medium break-words">Ramas de {board.data?.name ?? boardKey}</h1>
        <p className="text-muted">
          Ashlar no toca los repositorios: el borrado lo hacen n8n o un agente y registran aquí el
          resultado.
        </p>
      </div>
      <ErrorText>{error && errorMessage(error)}</ErrorText>
      {board.data && !board.data.cleanupEnabled && (
        <p className="text-muted">
          La limpieza de ramas está desactivada.{' '}
          <Link
            to="/b/$key/ajustes"
            params={{ key: boardKey }}
            className="text-accent-text underline"
          >
            Activarla en ajustes
          </Link>
        </p>
      )}
      <section className="space-y-2">
        <h2 className="text-lg font-medium">Pendientes</h2>
        {due.isPending && <p className="text-muted">Cargando…</p>}
        {due.data?.length === 0 && <p className="text-muted">No hay ramas pendientes.</p>}
        <ul className="space-y-2">
          {due.data?.map((item) => (
            <DueItem key={item.task} item={item} onRecord={() => setRecording(item)} />
          ))}
        </ul>
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-medium">Resultados registrados</h2>
        {results.isPending && <p className="text-muted">Cargando…</p>}
        {results.data?.length === 0 && <p className="text-muted">Todavía no hay resultados.</p>}
        <ul className="space-y-2">
          {results.data?.map((result) => (
            <li key={result.id} className={cardClass}>
              <p className="flex flex-wrap items-center gap-x-2">
                <TaskLink task={result.task} />
                <code className="min-w-0 break-all">{result.branch}</code>
              </p>
              <p>
                Local: {OUTCOME_LABELS[result.local]} · Remota: {OUTCOME_LABELS[result.remote]}
              </p>
              {result.reason && <p className="break-words text-muted">{result.reason}</p>}
              <p className="text-xs text-muted">
                {actorText(result.actor)} · {formatDate(result.createdAt)}
              </p>
            </li>
          ))}
        </ul>
      </section>
      {recording && <ResultDialog item={recording} onClose={() => setRecording(null)} />}
    </main>
  );
}
