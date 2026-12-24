import type { Task, TaskMove, TaskSummary } from '@ashlar/shared';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../lib/api.ts';
import { applyMove } from '../../lib/order.ts';
import { keys, POLL_MS, tasksQuery } from '../../lib/queries.ts';
import type { Patch } from '../../lib/sprints.ts';

const moveKey = (board: string) => ['move', board];

/** Optimistic move, rolled back if the server rejects it. */
export function useMove(board: string) {
  const queryClient = useQueryClient();
  const queryKey = keys.tasks(board);
  return useMutation({
    mutationKey: moveKey(board),
    scope: { id: `move-${board}` },
    mutationFn: ({ key, move }: { key: string; move: TaskMove; patch: Patch }) =>
      api<Task>(`/tasks/${key}/move`, 'POST', move),
    onMutate: async ({ key, move, patch }) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<TaskSummary[]>(queryKey);
      if (previous) queryClient.setQueryData(queryKey, applyMove(previous, key, move, patch));
      return { previous };
    },
    onError: (_error, _variables, context) => {
      queryClient.setQueryData(queryKey, context?.previous);
    },
    onSettled: (_data, _error, { key }) =>
      Promise.all(
        [queryKey, keys.task(key), keys.activity(key), keys.boards, keys.sprints(board)].map(
          (invalidated) => queryClient.invalidateQueries({ queryKey: invalidated }),
        ),
      ),
  });
}

/** Every task of a board, kept fresh, plus the means to move them. */
export function useBoardTasks(board: string) {
  const queryClient = useQueryClient();
  const [dragging, setDragging] = useState(false);
  const move = useMove(board);
  const moving = useIsMutating({ mutationKey: moveKey(board) }) > 0;
  // Agents move tasks on their own. Polling stops while the tab is hidden.
  const paused = dragging || moving;
  const tasks = useQuery({
    ...tasksQuery(board),
    refetchInterval: paused ? false : POLL_MS,
    refetchOnWindowFocus: !paused,
    refetchOnReconnect: !paused,
  });

  function onDragChange(next: boolean) {
    setDragging(next);
    // A request already in flight must not land in the middle of a drag.
    if (next) void queryClient.cancelQueries({ queryKey: keys.tasks(board) });
  }

  return { tasks, move, onDragChange };
}
