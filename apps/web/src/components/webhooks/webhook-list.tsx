import type { Board, Delivery, Webhook } from '@ashlar/shared';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { errorMessage } from '../../lib/api.ts';
import { t } from '../../lib/i18n.ts';
import { useApiMutation, webhookConfigQuery, webhooksQuery } from '../../lib/queries.ts';
import { describeRule } from '../../lib/webhooks.ts';
import { SecretDialog } from '../secret-dialog.tsx';
import { Button, ConfirmDialog, ErrorText } from '../ui.tsx';
import { useRuleNames } from './use-rule-names.ts';
import { WebhookForm } from './webhook-form.tsx';

type Action = { type: 'create' } | { type: 'edit' | 'delete'; webhook: Webhook };

export function WebhookList({ board }: { board: Board }) {
  const webhooks = useQuery(webhooksQuery(board.key));
  const config = useQuery(webhookConfigQuery);
  const names = useRuleNames(board);
  const write = useApiMutation([
    ['webhooks', board.key],
    ['deliveries', board.key],
  ]);
  const test = useApiMutation<Delivery>([['deliveries', board.key]]);
  const [action, setAction] = useState<Action | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const close = () => setAction(null);
  const path = `/boards/${board.key}/webhooks`;
  const error = webhooks.error ?? config.error ?? write.error ?? test.error;

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-medium">{t.common.webhooks}</h2>
        <Button
          variant="primary"
          disabled={!config.data}
          onClick={() => setAction({ type: 'create' })}
        >
          <Plus size={16} aria-hidden /> {t.webhooks.new}
        </Button>
      </div>
      <ErrorText>{error && errorMessage(error)}</ErrorText>
      <output className="block text-muted">
        {test.data && t.webhooks.testSent(test.data.webhook.name)}
      </output>
      {webhooks.isPending && <p className="text-muted">{t.common.loading}</p>}
      {webhooks.data?.length === 0 && (
        <p className="rounded-xl border border-dashed border-border p-6 text-muted">
          {t.webhooks.none}
        </p>
      )}
      <ul className="space-y-2">
        {webhooks.data?.map((webhook) => (
          <li key={webhook.id} className="space-y-2 rounded-xl border border-border bg-surface p-3">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium break-words">{webhook.name}</p>
                <p className="text-xs break-all text-muted">{webhook.url}</p>
              </div>
              <label className="flex min-h-9 shrink-0 cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  role="switch"
                  aria-checked={webhook.active}
                  className="size-5 accent-accent"
                  checked={webhook.active}
                  disabled={write.isPending}
                  onChange={(event) =>
                    write.mutate({
                      path: `${path}/${webhook.id}`,
                      method: 'PATCH',
                      body: { active: event.target.checked },
                    })
                  }
                />
                {t.webhooks.active}
                <span className="sr-only">: {webhook.name}</span>
              </label>
            </div>
            {webhook.rules.length ? (
              <ul className="list-disc pl-5 break-words">
                {webhook.rules.map((rule) => (
                  <li key={rule.id}>{describeRule(rule, names)}</li>
                ))}
              </ul>
            ) : (
              <p className="text-muted">{t.webhooks.noRules}</p>
            )}
            <div className="flex flex-wrap gap-1">
              <Button
                disabled={test.isPending}
                onClick={() => test.mutate({ path: `${path}/${webhook.id}/test`, method: 'POST' })}
              >
                {t.common.sendTest}
              </Button>
              <Button
                variant="ghost"
                disabled={!config.data}
                onClick={() => setAction({ type: 'edit', webhook })}
              >
                {t.common.edit}
              </Button>
              <Button variant="danger" onClick={() => setAction({ type: 'delete', webhook })}>
                {t.common.delete}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {config.data && (action?.type === 'create' || action?.type === 'edit') && (
        <WebhookForm
          board={board}
          config={config.data}
          current={action.type === 'edit' ? action.webhook : undefined}
          onClose={close}
          onSaved={(created) => {
            close();
            if (created) setSecret(created);
          }}
        />
      )}
      {action?.type === 'delete' && (
        <ConfirmDialog
          title={t.common.deleteItem(action.webhook.name)}
          confirmLabel={t.common.delete}
          onClose={close}
          onConfirm={() => {
            write.mutate({ path: `${path}/${action.webhook.id}`, method: 'DELETE' });
            close();
          }}
        >
          <p>{t.webhooks.deleteWarning}</p>
        </ConfirmDialog>
      )}
      {secret && (
        <SecretDialog
          title={t.webhooks.saveSecret}
          label={t.webhooks.secret}
          secret={secret}
          onClose={() => setSecret(null)}
        >
          <p>{t.webhooks.secretHint}</p>
        </SecretDialog>
      )}
    </section>
  );
}
