import { useNavigate, useSearch } from '@tanstack/react-router';
import { useCallback } from 'react';
import { SearchText } from '../components/list/filters.tsx';
import { GlobalTasks } from '../components/list/global-tasks.tsx';
import { t } from '../lib/i18n.ts';

export function SearchPage() {
  const { q = '' } = useSearch({ from: '/shell/buscar' });
  const navigate = useNavigate({ from: '/buscar' });
  const change = useCallback(
    (text: string) =>
      void navigate({
        search: (previous) => ({ ...previous, q: text || undefined }),
        replace: true,
      }),
    [navigate],
  );
  const text = q.trim();

  return (
    <main className="space-y-3 p-3 sm:p-4">
      <h1 className="text-xl font-medium">{t.shell.search}</h1>
      <search>
        <SearchText value={q} placeholder={t.list.search} onChange={change} />
      </search>
      {text && <GlobalTasks filter={{ q: text }} />}
    </main>
  );
}
