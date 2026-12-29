import type { Session } from '@ashlar/shared';
import { queryOptions } from '@tanstack/react-query';
import { api, ApiError } from './api.ts';
import { setLanguage } from './i18n.ts';

/** The language is chosen once for every device. Not being able to load it is no reason to fail. */
export const applyLanguage = ({ language }: Session) => setLanguage(language).catch(() => {});

export const sessionQuery = queryOptions({
  queryKey: ['session'],
  queryFn: async () => {
    try {
      const session = await api<Session>('/auth/session');
      await applyLanguage(session);
      return session;
    } catch (error) {
      if (error instanceof ApiError && error.problem.status === 401) return null;
      throw error;
    }
  },
  staleTime: 5 * 60_000,
});
