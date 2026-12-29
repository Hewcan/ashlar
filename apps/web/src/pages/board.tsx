import type { TaskSummary } from '@ashlar/shared';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useCallback } from 'react';
import { Kanban } from '../components/board/kanban.tsx';
import { useBoardTasks } from '../components/board/use-move.ts';
import { MoveError } from '../components/board/controls.tsx';
import { SearchText } from '../components/list/filters.tsx';
import { Button, ErrorText, Select } from '../components/ui.tsx';
import { errorMessage } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { parseBoardSearch } from '../lib/list.ts';
import type { BoardSearch } from '../lib/list.ts';
import { matches } from '../lib/order.ts';
import { agentsQuery, boardQuery, sprintsQuery } from '../lib/queries.ts';
import { formatRange, inCurrentScope } from '../lib/sprints.ts';

const toggle = 'aria-pressed:border-accent aria-pressed:font-medium';

export function BoardPage() {
  const { key } = useParams({ from: '/shell/b/$key' });
  return <BoardView key={key} boardKey={key} />;
}

function BoardView({ boardKey }: { boardKey: string }) {
  const filters = parseBoardSearch(useSearch({ from: '/shell/b/$key' }));
  const { label, assignee } = filters;
  const everything = filters.scope === 'all';
  const navigate = useNavigate({ from: '/b/$key' });
  const set = useCallback(
    (change: Partial<Record<keyof BoardSearch, string>>) =>
      void navigate({
        search: (previous) => ({
          task: previous.task,
          ...parseBoardSearch({ ...previous, ...change }),
        }),
        replace: true,
      }),
    [navigate],
  );
  const setText = useCallback((q: string) => set({ q }), [set]);
  const board = useQuery(boardQuery(boardKey));
  const agents = useQuery(agentsQuery);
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
          <p className="text-muted">{t.common.loading}</p>
        )}
      </main>
    );
  }

  const assignees = new Map([
    ['user', t.common.me],
    ...(agents.data ?? []).map((agent) => [agent.slug, agent.name] as const),
    ...tasks.data.flatMap((task) =>
      task.assignee ? [[task.assignee.slug, task.assignee.name] as const] : [],
    ),
  ]);
  // The URL may name a deleted agent or label: the active filter must be seen, but not inherited.
  const assigneeExists = !!assignee && assignees.has(assignee);
  if (assignee && assignee !== 'none' && !assigneeExists) assignees.set(assignee, assignee);
  const labels = board.data.labels.map((item) => item.name);
  const labelExists = !!label && labels.includes(label);
  if (label && !labelExists) labels.push(label);
  const visible = (task: TaskSummary) =>
    matches(task, filters) && (!enabled || everything || inCurrentScope(task));

  return (
    // Only scrolls when the screen is too short for the filters and a usable column.
    <main
      data-fit-screen
      className="relative flex h-full flex-col gap-3 overflow-y-auto px-3 pt-3 pb-[env(safe-area-inset-bottom)] sm:px-4 sm:pt-4"
    >
      <h1 className="text-xl font-medium break-words">{board.data.name}</h1>
      {enabled && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <fieldset className="flex gap-1">
            <legend className="sr-only">{t.board.shownTasks}</legend>
            <Button
              aria-pressed={!everything}
              className={toggle}
              onClick={() => set({ scope: '' })}
            >
              {t.common.activeSprint}
            </Button>
            <Button
              aria-pressed={everything}
              className={toggle}
              onClick={() => set({ scope: 'all' })}
            >
              {t.board.all}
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
        <SearchText value={filters.q ?? ''} placeholder={t.board.filter} onChange={setText} />
        <Select
          aria-label={t.board.filterByLabel}
          className="!w-auto max-w-full"
          value={label ?? ''}
          onChange={(event) => set({ label: event.target.value })}
        >
          <option value="">{t.board.allLabels}</option>
          {labels.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </Select>
        <Select
          aria-label={t.board.filterByAssignee}
          className="!w-auto max-w-full"
          value={assignee ?? ''}
          onChange={(event) => set({ assignee: event.target.value })}
        >
          <option value="">{t.board.anyAssignee}</option>
          <option value="none">{t.common.unassigned}</option>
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
        tasks={tasks.data.filter(visible)}
        create={{
          visible,
          values: {
            // The API creates unknown labels, which would bring back a deleted one.
            ...(labelExists && { labels: [label] }),
            ...(assigneeExists && { assignee }),
          },
        }}
        move={move}
        sprint={enabled ? { active } : null}
        onDragChange={onDragChange}
      />
    </main>
  );
}
