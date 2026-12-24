import type { Board, Webhook, WebhookConfig, WebhookSecret } from '@ashlar/shared';
import { Plus } from 'lucide-react';
import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage } from '../../lib/api.ts';
import { useApiMutation } from '../../lib/queries.ts';
import type { RuleDraft } from '../../lib/webhooks.ts';
import { Button, Dialog, ErrorText, Field, Input } from '../ui.tsx';
import { RuleFields } from './rule-fields.tsx';
import { useRuleNames } from './use-rule-names.ts';

const NEW_RULE: RuleDraft = {
  event: 'task.status_changed',
  fromStatusId: null,
  toStatusId: null,
  labelId: null,
  assignee: null,
  ignoreApiKeyId: null,
};

export function WebhookForm({
  board,
  config,
  current,
  onSaved,
  onClose,
}: {
  board: Board;
  config: WebhookConfig;
  current?: Webhook;
  onSaved: (secret?: string) => void;
  onClose: () => void;
}) {
  const names = useRuleNames(board);
  const save = useApiMutation<WebhookSecret | Webhook>([['webhooks', board.key]]);
  const nextId = useRef(0);
  const [rules, setRules] = useState<{ id: string; rule: RuleDraft }[]>(() =>
    current
      ? current.rules.map(({ id, ...rule }) => ({ id, rule }))
      : [{ id: 'first', rule: NEW_RULE }],
  );
  const suggested = config.n8nUrl ? `${config.n8nUrl.replace(/\/+$/, '')}/webhook/` : '';

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const secret = String(data.get('secret'));
    const body = {
      name: String(data.get('name')).trim(),
      url: String(data.get('url')).trim(),
      rules: rules.map((item) => item.rule),
      ...(secret ? { secret } : {}),
    };
    const path = `/boards/${board.key}/webhooks`;
    save.mutate(
      current
        ? { path: `${path}/${current.id}`, method: 'PATCH', body }
        : { path, method: 'POST', body },
      { onSuccess: (result) => onSaved('secret' in result ? result.secret : undefined) },
    );
  }

  return (
    <Dialog
      title={current ? `Editar «${current.name}»` : 'Nuevo webhook'}
      onClose={onClose}
      className="w-full max-w-xl"
    >
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nombre">
          <Input name="name" required maxLength={80} defaultValue={current?.name} />
        </Field>
        <Field
          label="URL"
          hint={
            config.allowedHosts.length
              ? `Hosts permitidos: ${config.allowedHosts.join(', ')}`
              : undefined
          }
        >
          <Input
            name="url"
            type="url"
            required
            pattern="https?://.+"
            maxLength={1000}
            placeholder="http://n8n:5678/webhook/…"
            defaultValue={current?.url ?? suggested}
          />
        </Field>
        {config.allowedHosts.length === 0 && (
          <p role="alert" className="text-danger">
            No hay hosts permitidos. Rellena WEBHOOK_ALLOWED_HOSTS en .env.
          </p>
        )}
        <Field
          label="Secreto (opcional)"
          hint={
            current
              ? 'Vacío: se mantiene el actual.'
              : 'Vacío: se genera uno. Mínimo 16 caracteres.'
          }
        >
          <Input
            name="secret"
            type="password"
            autoComplete="new-password"
            minLength={16}
            maxLength={200}
          />
        </Field>
        {rules.map(({ id, rule }, index) => (
          <RuleFields
            key={id}
            index={index}
            rule={rule}
            names={names}
            onChange={(next) =>
              setRules(rules.map((item) => (item.id === id ? { id, rule: next } : item)))
            }
            onRemove={() => setRules(rules.filter((item) => item.id !== id))}
          />
        ))}
        {rules.length === 0 && (
          <p className="text-muted">Sin reglas solo se llamará al enviar una prueba.</p>
        )}
        <Button
          disabled={rules.length >= 20}
          onClick={() => setRules([...rules, { id: `new-${nextId.current++}`, rule: NEW_RULE }])}
        >
          <Plus size={16} aria-hidden /> Añadir regla
        </Button>
        <ErrorText>{save.error && errorMessage(save.error)}</ErrorText>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant="primary" disabled={save.isPending}>
            {current ? 'Guardar' : 'Crear webhook'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
