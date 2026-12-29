import type { Task, TaskUpdate } from '@ashlar/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../lib/api.ts';
import { keys } from '../../lib/queries.ts';

export function useUpdateTask(key: string) {
  const queryClient = useQueryClient();
  return useMutation({
    // Serialized, so that each write sends the version left by the previous one.
    scope: { id: `task-${key}` },
    mutationFn: (changes: TaskUpdate) =>
      api<Task>(`/tasks/${key}`, 'PATCH', {
        ...changes,
        version: queryClient.getQueryData<Task>(keys.task(key))?.version,
      }),
    onSuccess: async (task) => {
      await queryClient.cancelQueries({ queryKey: keys.task(key) });
      queryClient.setQueryData(keys.task(key), task);
      for (const queryKey of [
        // Also the search and the inbox, which mix boards.
        ['tasks'],
        keys.board(task.board),
        keys.boards,
        keys.sprints(task.board),
        keys.activity(key),
      ]) {
        void queryClient.invalidateQueries({ queryKey });
      }
    },
    onError: async (error) => {
      if (error instanceof ApiError && error.problem.code === 'version_conflict') {
        await queryClient.invalidateQueries({ queryKey: keys.task(key) });
      }
    },
  });
}

export type UpdateTask = ReturnType<typeof useUpdateTask>;
