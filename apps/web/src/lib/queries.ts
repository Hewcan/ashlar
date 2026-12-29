import type {
  Activity,
  Agent,
  ApiKey,
  Board,
  BoardSummary,
  CleanupItem,
  CleanupResult,
  Comment,
  Delivery,
  DeliveryDetail,
  PushConfig,
  Sprint,
  SprintSummary,
  Task,
  TaskPage,
  TaskSummary,
  Webhook,
  WebhookConfig,
} from '@ashlar/shared';
import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { api } from './api.ts';

export const POLL_MS = 10_000;

export const keys = {
  boards: ['boards'] as const,
  board: (key: string) => ['board', key] as const,
  tasks: (board: string) => ['tasks', board] as const,
  task: (key: string) => ['task', key] as const,
  comments: (key: string) => ['comments', key] as const,
  activity: (key: string) => ['activity', key] as const,
  /** Prefix of the sprint list and of every sprint summary of a board. */
  sprints: (board: string) => ['sprints', board] as const,
};

export const boardsQuery = queryOptions({
  queryKey: keys.boards,
  queryFn: () => api<BoardSummary[]>('/boards'),
});

export const agentsQuery = queryOptions({
  queryKey: ['agents'],
  queryFn: () => api<Agent[]>('/agents'),
});

export const boardQuery = (key: string) =>
  queryOptions({ queryKey: keys.board(key), queryFn: () => api<Board>(`/boards/${key}`) });

async function fetchTasks(
  board: string,
  extra: Record<string, string> = {},
): Promise<TaskSummary[]> {
  const items: TaskSummary[] = [];
  let cursor: string | null = null;
  do {
    const query = new URLSearchParams({
      board,
      limit: '500',
      ...extra,
      ...(cursor ? { cursor } : {}),
    });
    const page: TaskPage = await api<TaskPage>(`/tasks?${query}`);
    items.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  return items;
}

export const tasksQuery = (board: string) =>
  queryOptions({ queryKey: keys.tasks(board), queryFn: () => fetchTasks(board) });

/** Last deleted first. Its key is under `tasks`, so whatever refreshes the tasks refreshes it. */
export const trashQuery = (board: string) =>
  queryOptions({
    queryKey: [...keys.tasks(board), 'trash'],
    queryFn: () => fetchTasks(board, { deleted: 'true', sort: 'updatedAt', order: 'desc' }),
  });

export const taskQuery = (key: string) =>
  queryOptions({ queryKey: keys.task(key), queryFn: () => api<Task>(`/tasks/${key}`) });

export const commentsQuery = (key: string) =>
  queryOptions({
    queryKey: keys.comments(key),
    queryFn: () => api<Comment[]>(`/tasks/${key}/comments`),
  });

export const activityQuery = (key: string) =>
  queryOptions({
    queryKey: keys.activity(key),
    queryFn: () => api<Activity[]>(`/tasks/${key}/activity`),
  });

export const apiKeysQuery = queryOptions({
  queryKey: ['api-keys'],
  queryFn: () => api<ApiKey[]>('/api-keys'),
});

export const webhookConfigQuery = queryOptions({
  queryKey: ['webhook-config'],
  queryFn: () => api<WebhookConfig>('/webhook-config'),
});

export const webhooksQuery = (board: string) =>
  queryOptions({
    queryKey: ['webhooks', board],
    queryFn: () => api<Webhook[]>(`/boards/${board}/webhooks`),
  });

export const DELIVERY_PAGE = 50;

export const deliveriesQuery = (board: string, filters: { webhook: string; status: string }) =>
  infiniteQueryOptions({
    queryKey: ['deliveries', board, filters],
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({ limit: String(DELIVERY_PAGE) });
      if (filters.webhook) query.set('webhook', filters.webhook);
      if (filters.status) query.set('status', filters.status);
      if (pageParam) query.set('before', pageParam);
      return api<Delivery[]>(`/boards/${board}/deliveries?${query}`);
    },
    initialPageParam: '',
    getNextPageParam: (page) =>
      page.length === DELIVERY_PAGE ? page.at(-1)!.createdAt : undefined,
  });

export const deliveryQuery = (board: string, id: string) =>
  queryOptions({
    queryKey: ['delivery', board, id],
    queryFn: () => api<DeliveryDetail>(`/boards/${board}/deliveries/${id}`),
  });

export const sprintsQuery = (board: string) =>
  queryOptions({
    queryKey: keys.sprints(board),
    queryFn: () => api<Sprint[]>(`/boards/${board}/sprints?limit=50`),
  });

export const sprintQuery = (board: string, ref: string) =>
  queryOptions({
    queryKey: [...keys.sprints(board), ref],
    queryFn: () => api<SprintSummary>(`/boards/${board}/sprints/${ref}`),
  });

export const cleanupDueQuery = (board: string) =>
  queryOptions({
    queryKey: ['cleanup', board, 'due'],
    queryFn: () => api<CleanupItem[]>(`/cleanup/due?board=${board}`),
  });

export const cleanupResultsQuery = (board: string) =>
  queryOptions({
    queryKey: ['cleanup', board, 'results'],
    queryFn: () => api<CleanupResult[]>(`/cleanup/results?board=${board}&limit=100`),
  });

export const pushConfigQuery = queryOptions({
  queryKey: ['notifications'],
  queryFn: () => api<PushConfig>('/notifications'),
});

interface Request {
  path: string;
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
}

/** Plain write followed by a refetch of everything it may have changed. */
export function useApiMutation<T = unknown>(invalidate: readonly (readonly string[])[]) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ path, method, body }: Request) => api<T>(path, method, body),
    onSettled: () =>
      Promise.all(invalidate.map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
  });
}
