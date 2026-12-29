import { useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { ErrorText } from '../components/ui.tsx';
import { Deliveries } from '../components/webhooks/deliveries.tsx';
import { WebhookList } from '../components/webhooks/webhook-list.tsx';
import { errorMessage } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { boardQuery } from '../lib/queries.ts';

export function WebhooksPage() {
  const { key } = useParams({ from: '/shell/b/$key/webhooks' });
  const board = useQuery(boardQuery(key));
  return (
    <main className="max-w-3xl space-y-8 p-4 sm:p-6">
      <h1 className="text-xl font-medium break-words">
        {t.webhooks.titleOf(board.data?.name ?? key)}
      </h1>
      <ErrorText>{board.error && errorMessage(board.error)}</ErrorText>
      {board.data && (
        // Remounted per board so that filters and dialogs do not carry over.
        <div key={board.data.id} className="space-y-8">
          <WebhookList board={board.data} />
          <Deliveries board={board.data} />
        </div>
      )}
    </main>
  );
}
