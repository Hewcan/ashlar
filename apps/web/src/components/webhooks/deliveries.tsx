import { DELIVERY_STATUSES } from '@ashlar/shared';
import type { Board, Delivery } from '@ashlar/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { CircleCheck, CircleX, Clock } from 'lucide-react';
import { useState } from 'react';
import { errorMessage } from '../../lib/api.ts';
import { t } from '../../lib/i18n.ts';
import {
  deliveriesQuery,
  deliveryQuery,
  useApiMutation,
  webhooksQuery,
} from '../../lib/queries.ts';
import { formatDate } from '../../lib/text.ts';
import { eventText } from '../../lib/webhooks.ts';
import { Button, Dialog, ErrorText, Select } from '../ui.tsx';

const STATUS = {
  pending: { icon: Clock, color: 'text-muted' },
  delivered: { icon: CircleCheck, color: 'text-[var(--status-done)]' },
  failed: { icon: CircleX, color: 'text-danger' },
} satisfies Record<Delivery['status'], unknown>;

function Result({ delivery }: { delivery: Delivery }) {
  const { icon: Icon, color } = STATUS[delivery.status];
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Icon size={16} aria-hidden className={color} />
      {t.deliveries.statuses[delivery.status]}
      {delivery.status === 'pending' && delivery.nextAttemptAt && (
        <span className="text-muted">
          · {t.deliveries.nextAttempt(formatDate(delivery.nextAttemptAt))}
        </span>
      )}
    </span>
  );
}

const meta = ({ attempts, responseStatus, durationMs }: Delivery) =>
  [
    t.deliveries.attempts(attempts),
    responseStatus !== null && `HTTP ${responseStatus}`,
    durationMs !== null && `${durationMs} ms`,
  ]
    .filter(Boolean)
    .join(' · ');

function Resend({ board, delivery }: { board: string; delivery: Delivery }) {
  const resend = useApiMutation([['deliveries', board]]);
  return (
    <>
      <Button
        disabled={resend.isPending}
        onClick={() =>
          resend.mutate({
            path: `/boards/${board}/deliveries/${delivery.id}/resend`,
            method: 'POST',
          })
        }
      >
        {t.deliveries.resend}
      </Button>
      <output className="self-center text-muted">{resend.isSuccess && t.deliveries.resent}</output>
      <ErrorText>{resend.error && errorMessage(resend.error)}</ErrorText>
    </>
  );
}

function Detail({ board, id, onClose }: { board: string; id: string; onClose: () => void }) {
  const delivery = useQuery({
    ...deliveryQuery(board, id),
    refetchInterval: (query) => (query.state.data?.status === 'pending' ? 5_000 : false),
  });
  const data = delivery.data;
  const block =
    'max-h-72 overflow-auto rounded-lg border border-border bg-bg p-3 text-xs whitespace-pre-wrap break-all';

  return (
    <Dialog title={t.deliveries.detail} onClose={onClose} className="w-full max-w-2xl">
      <ErrorText>{delivery.error && errorMessage(delivery.error)}</ErrorText>
      {delivery.isPending && <p className="text-muted">{t.common.loading}</p>}
      {data && (
        <>
          <p>
            {data.webhook.name} · {eventText(data.event)} · {formatDate(data.createdAt)}
          </p>
          <p>
            <Result delivery={data} />
          </p>
          <p className="text-muted">{meta(data)}</p>
          {data.error && <p className="break-words text-danger">{data.error}</p>}
          <h3 className="font-medium">{t.deliveries.payload}</h3>
          <pre className={block}>{JSON.stringify(data.payload, null, 2)}</pre>
          <h3 className="font-medium">{t.deliveries.response}</h3>
          {data.responseBody ? (
            <pre className={block}>{data.responseBody}</pre>
          ) : (
            <p className="text-muted">{t.deliveries.noResponse}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Resend board={board} delivery={data} />
          </div>
        </>
      )}
    </Dialog>
  );
}

export function Deliveries({ board }: { board: Board }) {
  const webhooks = useQuery(webhooksQuery(board.key));
  const [filters, setFilters] = useState({ webhook: '', status: '' });
  const [detail, setDetail] = useState<string | null>(null);
  const deliveries = useInfiniteQuery({
    ...deliveriesQuery(board.key, filters),
    // Interval refetches stop by themselves while the tab is hidden.
    refetchInterval: (query) =>
      query.state.data?.pages.some((page) => page.some((item) => item.status === 'pending'))
        ? 5_000
        : 15_000,
  });
  const items = deliveries.data?.pages.flat() ?? [];

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-medium">{t.deliveries.title}</h2>
      <div className="flex flex-wrap gap-2">
        <Select
          aria-label={t.deliveries.filterByWebhook}
          className="!w-auto max-w-full"
          value={filters.webhook}
          onChange={(event) => setFilters({ ...filters, webhook: event.target.value })}
        >
          <option value="">{t.deliveries.allWebhooks}</option>
          {webhooks.data?.map((webhook) => (
            <option key={webhook.id} value={webhook.id}>
              {webhook.name}
            </option>
          ))}
        </Select>
        <Select
          aria-label={t.deliveries.filterByResult}
          className="!w-auto"
          value={filters.status}
          onChange={(event) => setFilters({ ...filters, status: event.target.value })}
        >
          <option value="">{t.deliveries.anyResult}</option>
          {DELIVERY_STATUSES.map((status) => (
            <option key={status} value={status}>
              {t.deliveries.statuses[status]}
            </option>
          ))}
        </Select>
      </div>
      <ErrorText>{deliveries.error && errorMessage(deliveries.error)}</ErrorText>
      {deliveries.isPending && <p className="text-muted">{t.common.loading}</p>}
      {deliveries.data && items.length === 0 && <p className="text-muted">{t.deliveries.none}</p>}
      <ul className="space-y-2">
        {items.map((delivery) => (
          <li
            key={delivery.id}
            className="space-y-1 rounded-xl border border-border bg-surface p-3"
          >
            <p className="flex flex-wrap items-center gap-x-3">
              <span className="font-medium">{eventText(delivery.event)}</span>
              {delivery.task && (
                <Link
                  to="."
                  search={(previous) => ({ ...previous, task: delivery.task! })}
                  className="inline-flex min-h-9 items-center text-accent-text underline"
                >
                  {delivery.task}
                </Link>
              )}
              <span className="min-w-0 break-words text-muted">{delivery.webhook.name}</span>
              <span className="ml-auto text-xs text-muted">{formatDate(delivery.createdAt)}</span>
            </p>
            <p>
              <Result delivery={delivery} />
            </p>
            <p className="text-xs text-muted">{meta(delivery)}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" onClick={() => setDetail(delivery.id)}>
                {t.deliveries.showDetail}
              </Button>
              <Resend board={board.key} delivery={delivery} />
            </div>
          </li>
        ))}
      </ul>
      {deliveries.hasNextPage && (
        <Button
          disabled={deliveries.isFetchingNextPage}
          onClick={() => void deliveries.fetchNextPage()}
        >
          {t.common.showOlder}
        </Button>
      )}
      {detail && <Detail board={board.key} id={detail} onClose={() => setDetail(null)} />}
    </section>
  );
}
