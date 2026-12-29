import type { AuditEntry } from '@ashlar/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { api, errorMessage } from '../../lib/api.ts';
import { t } from '../../lib/i18n.ts';
import { actorText, formatDate } from '../../lib/text.ts';
import { Button, ErrorText } from '../ui.tsx';

const PAGE = 50;

export function AuditLog() {
  const log = useInfiniteQuery({
    queryKey: ['audit'],
    initialPageParam: '',
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({ limit: String(PAGE) });
      if (pageParam) query.set('before', pageParam);
      return api<AuditEntry[]>(`/audit?${query}`);
    },
    getNextPageParam: (page) => (page.length === PAGE ? page.at(-1)!.at : undefined),
  });
  const entries = log.data?.pages.flat() ?? [];
  const { date, author, action, target, result, ip } = t.audit;

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-medium">{t.audit.title}</h2>
      <ErrorText>{log.error && errorMessage(log.error)}</ErrorText>
      <div className="max-h-96 overflow-auto rounded-xl border border-border bg-surface">
        <table className="w-full text-left">
          <thead className="sticky top-0 bg-surface text-xs text-muted">
            <tr>
              {[date, author, action, target, result, ip].map((title) => (
                <th key={title} scope="col" className="px-3 py-2 font-medium">
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr key={entry.id} className="border-t border-border">
                <td className="px-3 py-1.5 whitespace-nowrap">{formatDate(entry.at)}</td>
                <td className="px-3 py-1.5">
                  {entry.actor ? actorText(entry.actor) : t.audit.anonymous}
                </td>
                <td className="px-3 py-1.5">
                  <code className="text-xs">{entry.action}</code>
                </td>
                <td className="px-3 py-1.5 break-all">{entry.target}</td>
                <td className={`px-3 py-1.5 ${entry.status >= 400 ? 'text-danger' : ''}`}>
                  {entry.status < 400 ? t.audit.ok : t.audit.rejected(entry.status)}
                </td>
                <td className="px-3 py-1.5">{entry.ip}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {log.hasNextPage && (
        <Button disabled={log.isFetching} onClick={() => void log.fetchNextPage()}>
          {t.common.showOlder}
        </Button>
      )}
    </section>
  );
}
