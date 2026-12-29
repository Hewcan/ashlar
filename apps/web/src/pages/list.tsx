import { TASK_SORTS } from '@ashlar/shared';
import type { Task, TaskPage, TaskUpdate } from '@ashlar/shared';
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useCallback } from 'react';
import { ListFilters } from '../components/list/filters.tsx';
import { TaskCards, TaskTable } from '../components/list/results.tsx';
import { Button, ErrorText, Select } from '../components/ui.tsx';
import { api, errorMessage } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { parseListSearch, toTaskQuery } from '../lib/list.ts';
import type { ListSearch, ListSort } from '../lib/list.ts';
import { useMediaQuery } from '../lib/media.ts';
import { agentsQuery, boardQuery, keys, POLL_MS, sprintsQuery } from '../lib/queries.ts';

const sortLabels = (): Record<ListSort, string> => ({
  rank: t.list.manualOrder,
  key: t.common.key,
  title: t.common.title,
  priority: t.common.priority,
  status: t.common.status,
  createdAt: t.list.created,
  updatedAt: t.common.updated,
});

export function ListPage() {
  const { key } = useParams({ from: '/shell/b/$key/lista' });
  return <ListView key={key} boardKey={key} />;
}

function ListView({ boardKey }: { boardKey: string }) {
  const queryClient = useQueryClient();
  const search = useSearch({ from: '/shell/b/$key/lista' });
  const navigate = useNavigate({ from: '/b/$key/lista' });
  const wide = useMediaQuery('(min-width: 768px)');
  const board = useQuery(boardQuery(boardKey));
  const agents = useQuery(agentsQuery);
  const sprints = useQuery(sprintsQuery(boardKey));
  const filters = parseListSearch(search);
  const tasks = useInfiniteQuery({
    queryKey: [...keys.tasks(boardKey), 'list', filters],
    queryFn: ({ pageParam }) =>
      api<TaskPage>(`/tasks?${toTaskQuery(boardKey, filters, pageParam)}`),
    initialPageParam: '',
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
    refetchInterval: POLL_MS,
  });

  const update = useMutation({
    mutationFn: ({ key, changes, version }: Update) =>
      api<Task>(`/tasks/${key}`, 'PATCH', { ...changes, version }),
    onSettled: (_data, _error, { key }) =>
      Promise.all(
        [keys.tasks(boardKey), keys.task(key), keys.boards, keys.sprints(boardKey)].map(
          (queryKey) => queryClient.invalidateQueries({ queryKey }),
        ),
      ),
  });

  const change = useCallback(
    (next: ListSearch) =>
      void navigate({
        search: (previous) => ({
          task: previous.task,
          ...parseListSearch({ ...previous, ...next }),
        }),
        replace: true,
      }),
    [navigate],
  );
  // Unlike `change`, drops the order the next state no longer has.
  const sortBy = (next: ListSearch) =>
    void navigate({ search: (previous) => ({ task: previous.task, ...next }), replace: true });

  const items = tasks.data?.pages.flatMap((page) => page.items) ?? [];
  const total = tasks.data?.pages[0]?.total;
  const error = board.error ?? tasks.error ?? update.error;
  const rows = board.data
    ? items.map((task) => ({
        task,
        board: board.data,
        agents: agents.data ?? [],
        pending:
          update.isPending && update.variables.key === task.key
            ? update.variables.changes
            : undefined,
        onUpdate: (changes: TaskUpdate) =>
          update.mutate({ key: task.key, changes, version: task.version }),
        onOpen: () => void navigate({ search: (previous) => ({ ...previous, task: task.key }) }),
      }))
    : [];

  return (
    <main className="space-y-3 p-3 sm:p-4">
      <h1 className="text-xl font-medium break-words">
        {t.list.titleOf(board.data?.name ?? boardKey)}
      </h1>
      {board.data && (
        <ListFilters
          search={filters}
          collapsed={!wide}
          board={board.data}
          agents={agents.data ?? []}
          sprints={sprints.data ?? []}
          onChange={change}
        />
      )}
      {!wide && (
        <div className="flex gap-2">
          <Select
            aria-label={t.list.sortBy}
            value={filters.sort ?? 'rank'}
            onChange={(event) => change({ sort: event.target.value as ListSort })}
          >
            {TASK_SORTS.map((sort) => (
              <option key={sort} value={sort}>
                {sortLabels()[sort]}
              </option>
            ))}
          </Select>
          <Button
            onClick={() => {
              const { order, ...rest } = filters;
              sortBy(order ? rest : { ...rest, order: 'desc' });
            }}
          >
            {filters.order ? t.list.descending : t.list.ascending}
          </Button>
        </div>
      )}
      <ErrorText>{error && errorMessage(error)}</ErrorText>
      <output className="block text-muted">
        {total === undefined ? t.common.loading : t.common.tasks(total)}
      </output>
      {items.length > 0 &&
        (wide ? (
          <TaskTable rows={rows} search={filters} onSort={sortBy} />
        ) : (
          <TaskCards rows={rows} />
        ))}
      {tasks.hasNextPage && (
        <Button disabled={tasks.isFetchingNextPage} onClick={() => void tasks.fetchNextPage()}>
          {t.list.loadMore}
        </Button>
      )}
    </main>
  );
}

interface Update {
  key: string;
  changes: TaskUpdate;
  version: number;
}
