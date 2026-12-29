import type { TaskPage } from '@ashlar/shared';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { api, errorMessage } from '../../lib/api.ts';
import { t } from '../../lib/i18n.ts';
import { PAGE_SIZE } from '../../lib/list.ts';
import { keys, POLL_MS } from '../../lib/queries.ts';
import { cardClass, TaskCardContent } from '../board/card.tsx';
import { StatusIcon } from '../icons.tsx';
import { Button, ErrorText } from '../ui.tsx';

/** Tasks of every board that match a filter, the most recently updated first. */
export function GlobalTasks({ filter }: { filter: { q: string } | { category: string } }) {
  const navigate = useNavigate();
  const tasks = useInfiniteQuery({
    queryKey: [...keys.tasks(''), filter],
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({
        ...filter,
        sort: 'updatedAt',
        order: 'desc',
        limit: String(PAGE_SIZE),
      });
      if (pageParam) query.set('cursor', pageParam);
      return api<TaskPage>(`/tasks?${query}`);
    },
    initialPageParam: '',
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
    refetchInterval: POLL_MS,
  });
  const total = tasks.data?.pages[0]?.total;

  return (
    <div className="space-y-3">
      <ErrorText>{tasks.error && errorMessage(tasks.error)}</ErrorText>
      <output className="block text-muted">
        {total !== undefined ? t.common.tasks(total) : tasks.isPending && t.common.loading}
      </output>
      <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {tasks.data?.pages
          .flatMap((page) => page.items)
          .map((task) => (
            <li key={task.id} className={`min-w-0 ${cardClass}`}>
              <TaskCardContent
                task={task}
                onOpen={() =>
                  void navigate({
                    to: '.',
                    search: (previous) => ({ ...previous, task: task.key }),
                  })
                }
                actions={
                  <span className="flex min-h-9 min-w-0 items-center gap-1">
                    <StatusIcon category={task.status.category} color={task.status.color} />
                    <span className="truncate">{task.status.name}</span>
                  </span>
                }
              />
            </li>
          ))}
      </ul>
      {tasks.hasNextPage && (
        <Button disabled={tasks.isFetchingNextPage} onClick={() => void tasks.fetchNextPage()}>
          {t.list.loadMore}
        </Button>
      )}
    </div>
  );
}
