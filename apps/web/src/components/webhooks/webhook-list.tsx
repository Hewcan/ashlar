import type { Board, Delivery, Webhook } from '@ashlar/shared';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { errorMessage } from '../../lib/api.ts';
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
        <h2 className="text-lg font-medium">Webhooks</h2>
        <Button
          variant="primary"
          disabled={!config.data}
          onClick={() => setAction({ type: 'create' })}
        >
          <Plus size={16} aria-hidden /> Nuevo webhook
        </Button>
      </div>
      <ErrorText>{error && errorMessage(error)}</ErrorText>
      <output className="block text-muted">
        {test.data && `Prueba de «${test.data.webhook.name}» enviada: mira el registro.`}
      </output>
      {webhooks.isPending && <p className="text-muted">Cargando…</p>}
      {webhooks.data?.length === 0 && (
        <p className="rounded-xl border border-dashed border-border p-6 text-muted">
          No hay webhooks. Un webhook avisa a n8n u otra aplicación cuando pasa algo en este
          tablero, por ejemplo cuando una tarea llega a revisión.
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
                Activo<span className="sr-only">: {webhook.name}</span>
              </label>
            </div>
            {webhook.rules.length ? (
              <ul className="list-disc pl-5 break-words">
                {webhook.rules.map((rule) => (
                  <li key={rule.id}>{describeRule(rule, names)}</li>
                ))}
              </ul>
            ) : (
              <p className="text-muted">Sin reglas.</p>
            )}
            <div className="flex flex-wrap gap-1">
              <Button
                disabled={test.isPending}
                onClick={() => test.mutate({ path: `${path}/${webhook.id}/test`, method: 'POST' })}
              >
                Enviar prueba
              </Button>
              <Button
                variant="ghost"
                disabled={!config.data}
                onClick={() => setAction({ type: 'edit', webhook })}
              >
                Editar
              </Button>
              <Button variant="danger" onClick={() => setAction({ type: 'delete', webhook })}>
                Borrar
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
          title={`Borrar «${action.webhook.name}»`}
          confirmLabel="Borrar"
          onClose={close}
          onConfirm={() => {
            write.mutate({ path: `${path}/${action.webhook.id}`, method: 'DELETE' });
            close();
          }}
        >
          <p>Se dejará de llamar a esta URL. No se puede deshacer.</p>
        </ConfirmDialog>
      )}
      {secret && (
        <SecretDialog
          title="Guarda el secreto del webhook"
          label="Secreto"
          secret={secret}
          onClose={() => setSecret(null)}
        >
          <p>Solo se muestra ahora. Úsalo para verificar la firma HMAC en n8n.</p>
        </SecretDialog>
      )}
    </section>
  );
}
