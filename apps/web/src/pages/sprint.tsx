import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { Summary } from '../components/sprint/summary.tsx';
import { ErrorText, Select } from '../components/ui.tsx';
import { errorMessage } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { agentsQuery, boardQuery, POLL_MS, sprintQuery, sprintsQuery } from '../lib/queries.ts';
import { formatRange } from '../lib/sprints.ts';

export function SprintPage() {
  const { key } = useParams({ from: '/shell/b/$key/sprint' });
  return <SprintView key={key} boardKey={key} />;
}

function SprintView({ boardKey }: { boardKey: string }) {
  const [selected, setSelected] = useState<string | null>(null);
  const board = useQuery(boardQuery(boardKey));
  const agents = useQuery(agentsQuery);
  const sprints = useQuery({ ...sprintsQuery(boardKey), refetchInterval: 60_000 });
  const current =
    sprints.data?.find((sprint) => sprint.id === selected) ??
    sprints.data?.find((sprint) => sprint.status === 'active') ??
    sprints.data?.[0];
  const summary = useQuery({
    ...sprintQuery(boardKey, current?.id ?? ''),
    enabled: !!current,
    refetchInterval: POLL_MS,
  });
  const error = board.error ?? sprints.error ?? summary.error;
  const assigneeName = (assignee: string | null) => {
    if (!assignee) return t.common.unassigned;
    if (assignee === 'user') return t.common.me;
    return agents.data?.find((agent) => agent.slug === assignee)?.name ?? assignee;
  };

  return (
    <main className="max-w-3xl space-y-4 p-4 sm:p-6">
      <h1 className="text-xl font-medium break-words">
        {t.sprint.titleOf(board.data?.name ?? boardKey)}
      </h1>
      <ErrorText>{error && errorMessage(error)}</ErrorText>
      {board.data && !board.data.sprintsEnabled && (
        <p className="text-muted">
          {t.common.sprintsDisabled}{' '}
          <Link
            to="/b/$key/ajustes"
            params={{ key: boardKey }}
            className="text-accent-text underline"
          >
            {t.common.sprintsEnable}
          </Link>
        </p>
      )}
      {sprints.data?.length === 0 && <p className="text-muted">{t.sprint.noneYet}</p>}
      {current && board.data && (
        <>
          <Select
            aria-label={t.common.sprint}
            value={current.id}
            onChange={(event) => setSelected(event.target.value)}
          >
            {sprints.data?.map((sprint) => (
              <option key={sprint.id} value={sprint.id}>
                {sprint.name} ({t.sprint.statuses[sprint.status]})
              </option>
            ))}
          </Select>
          <p className="text-muted">{formatRange(current, board.data.timezone)}</p>
          {summary.data ? (
            <Summary summary={summary.data} assigneeName={assigneeName} />
          ) : (
            !error && <p className="text-muted">{t.common.loading}</p>
          )}
        </>
      )}
    </main>
  );
}
