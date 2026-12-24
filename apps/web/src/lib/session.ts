import type { Session } from '@ashlar/shared';
import { queryOptions } from '@tanstack/react-query';
import { api, ApiError } from './api.ts';

export const sessionQuery = queryOptions({
  queryKey: ['session'],
  queryFn: async () => {
    try {
      return await api<Session>('/auth/session');
    } catch (error) {
      if (error instanceof ApiError && error.problem.status === 401) return null;
      throw error;
    }
  },
  staleTime: 5 * 60_000,
});
