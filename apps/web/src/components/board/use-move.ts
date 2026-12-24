import type { Status, Task, TaskMove, TaskSummary } from '@ashlar/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api.ts';
import { applyMove } from '../../lib/order.ts';
import { keys } from '../../lib/queries.ts';

export const moveKey = (board: string) => ['move', board];

/** Optimistic move, rolled back if the server rejects it. */
export function useMove(board: string) {
  const queryClient = useQueryClient();
  const queryKey = keys.tasks(board);
  return useMutation({
    mutationKey: moveKey(board),
    scope: { id: `move-${board}` },
    mutationFn: ({ key, move }: { key: string; move: TaskMove; status: Status }) =>
      api<Task>(`/tasks/${key}/move`, 'POST', move),
    onMutate: async ({ key, move, status }) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<TaskSummary[]>(queryKey);
      if (previous) queryClient.setQueryData(queryKey, applyMove(previous, key, move, status));
      return { previous };
    },
    onError: (_error, _variables, context) => {
      queryClient.setQueryData(queryKey, context?.previous);
    },
    onSettled: (_data, _error, { key }) =>
      Promise.all(
        [queryKey, keys.task(key), keys.activity(key), keys.boards].map((invalidated) =>
          queryClient.invalidateQueries({ queryKey: invalidated }),
        ),
      ),
  });
}
