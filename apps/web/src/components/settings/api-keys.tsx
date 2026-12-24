import type { ApiKey, ApiKeySecret, Scope } from '@ashlar/shared';
import { useQuery } from '@tanstack/react-query';
import { Copy, Plus } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage } from '../../lib/api.ts';
import { agentsQuery, apiKeysQuery, boardsQuery, useApiMutation } from '../../lib/queries.ts';
import { formatDate } from '../../lib/text.ts';
import { Button, ConfirmDialog, Dialog, ErrorText, Field, Input, Select } from '../ui.tsx';

const SCOPE_LABELS: Record<Scope, string> = {
  read: 'Lectura',
  write: 'Escritura',
  admin: 'Administración',
};

const scopeOptions = Object.entries(SCOPE_LABELS).map(([value, label]) => (
  <option key={value} value={value}>
    {label}
  </option>
));

function accessText({ allBoards, boards }: ApiKey): string {
  const parts = boards.map(({ board, scope }) => `${board}: ${SCOPE_LABELS[scope]}`);
  if (allBoards) parts.unshift(`${parts.length ? 'Resto' : 'Todos'}: ${SCOPE_LABELS[allBoards]}`);
  return parts.join(' · ');
}

function KeyForm({
  current,
  onSaved,
  onClose,
}: {
  current?: ApiKey;
  onSaved: (secret?: string) => void;
  onClose: () => void;
}) {
  const agents = useQuery(agentsQuery);
  const boards = useQuery(boardsQuery);
  const save = useApiMutation<ApiKeySecret | ApiKey>([['api-keys']]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? '');
    const expires = text('expires');
    const body = {
      name: text('name'),
      agent: text('agent') || null,
      allBoards: text('all') || null,
      boards: (boards.data ?? [])
        .map((board) => ({ board: board.key, scope: text(`board:${board.key}`) }))
        .filter(({ scope }) => scope),
      // Valid until the end of the chosen day, in the browser's time zone.
      expiresAt: expires ? new Date(`${expires}T23:59:59`).toISOString() : null,
    };
    save.mutate(
      current
        ? { path: `/api-keys/${current.id}`, method: 'PATCH', body }
        : { path: '/api-keys', method: 'POST', body },
      { onSuccess: (result) => onSaved('secret' in result ? result.secret : undefined) },
    );
  }

  if (!agents.data || !boards.data) return null;
  return (
    <Dialog title={current ? `Editar «${current.name}»` : 'Nueva API key'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nombre">
          <Input name="name" required maxLength={80} defaultValue={current?.name} />
        </Field>
        <Field label="Agente" hint="Sus cambios quedarán firmados con este nombre en el historial.">
          <Select name="agent" defaultValue={current?.agent?.slug ?? ''}>
            <option value="">Ninguno (n8n u otra aplicación)</option>
            {agents.data.map((agent) => (
              <option key={agent.id} value={agent.slug}>
                {agent.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Permiso en todos los tableros" hint="Incluye los tableros que crees después.">
          <Select name="all" defaultValue={current?.allBoards ?? ''}>
            <option value="">Ninguno</option>
            {scopeOptions}
          </Select>
        </Field>
        <fieldset className="space-y-2">
          <legend className="mb-1.5 font-medium">Permiso por tablero</legend>
          {boards.data.map((board) => (
            <label key={board.id} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate">{board.name}</span>
              <Select
                name={`board:${board.key}`}
                className="!w-44"
                defaultValue={
                  current?.boards.find((grant) => grant.board === board.key)?.scope ?? ''
                }
              >
                <option value="">El general</option>
                {scopeOptions}
              </Select>
            </label>
          ))}
        </fieldset>
        <Field label="Caducidad (opcional)">
          <Input
            name="expires"
            type="date"
            defaultValue={
              current?.expiresAt ? new Date(current.expiresAt).toLocaleDateString('sv') : undefined
            }
          />
        </Field>
        <ErrorText>{save.error && errorMessage(save.error)}</ErrorText>
        <Button type="submit" variant="primary" disabled={save.isPending}>
          {current ? 'Guardar' : 'Crear API key'}
        </Button>
      </form>
    </Dialog>
  );
}

function SecretDialog({ secret, onClose }: { secret: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Dialog title="Guarda esta API key" onClose={onClose}>
      <p>Solo se muestra ahora. Si la pierdes, tendrás que rotarla.</p>
      <Input
        readOnly
        value={secret}
        aria-label="API key"
        onFocus={(event) => event.target.select()}
      />
      <Button
        variant="primary"
        onClick={() => void navigator.clipboard.writeText(secret).then(() => setCopied(true))}
      >
        <Copy size={16} aria-hidden /> {copied ? 'Copiada' : 'Copiar'}
      </Button>
    </Dialog>
  );
}

type Action = { type: 'edit' | 'rotate' | 'revoke'; key: ApiKey } | { type: 'create' };

export function ApiKeys() {
  const apiKeys = useQuery(apiKeysQuery);
  const write = useApiMutation<ApiKeySecret>([['api-keys']]);
  const [action, setAction] = useState<Action | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [grace, setGrace] = useState('0');
  const close = () => setAction(null);

  function rotate(key: ApiKey) {
    write.mutate(
      { path: `/api-keys/${key.id}/rotate`, method: 'POST', body: { graceHours: Number(grace) } },
      { onSuccess: (result) => setSecret(result.secret) },
    );
    close();
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-medium">API keys</h2>
        <Button variant="primary" onClick={() => setAction({ type: 'create' })}>
          <Plus size={16} aria-hidden /> Nueva API key
        </Button>
      </div>
      <p className="text-muted">
        Una por agente y otra para n8n. La documentación de la API está en{' '}
        <a href="/docs/" className="text-accent-text underline">
          /docs
        </a>
        .
      </p>
      <ErrorText>{write.error && errorMessage(write.error)}</ErrorText>
      <ul className="space-y-2">
        {apiKeys.data?.map((key) => {
          const expired = key.expiresAt !== null && new Date(key.expiresAt) < new Date();
          return (
            <li
              key={key.id}
              className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border bg-surface p-3"
            >
              <div className="min-w-0 flex-1 basis-64">
                <p className={key.revokedAt ? 'text-muted line-through' : 'font-medium'}>
                  {key.name} <code className="text-xs font-normal text-muted">{key.prefix}…</code>
                </p>
                <p className="text-xs text-muted">{accessText(key)}</p>
                <p className="text-xs text-muted">
                  {key.agent ? `${key.agent.name} · ` : ''}
                  {key.lastUsedAt
                    ? `Último uso: ${formatDate(key.lastUsedAt)} desde ${key.lastUsedIp}`
                    : 'Sin usar'}
                  {key.expiresAt &&
                    ` · ${expired ? 'Caducó' : 'Caduca'}: ${formatDate(key.expiresAt)}`}
                </p>
              </div>
              {key.revokedAt ? (
                <span className="text-xs text-muted">Revocada</span>
              ) : (
                <div className="flex gap-1">
                  <Button variant="ghost" onClick={() => setAction({ type: 'edit', key })}>
                    Editar
                  </Button>
                  <Button variant="ghost" onClick={() => setAction({ type: 'rotate', key })}>
                    Rotar
                  </Button>
                  <Button variant="danger" onClick={() => setAction({ type: 'revoke', key })}>
                    Revocar
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {(action?.type === 'create' || action?.type === 'edit') && (
        <KeyForm
          current={action.type === 'edit' ? action.key : undefined}
          onClose={close}
          onSaved={(created) => {
            close();
            if (created) setSecret(created);
          }}
        />
      )}
      {action?.type === 'rotate' && (
        <ConfirmDialog
          title={`Rotar «${action.key.name}»`}
          confirmLabel="Rotar"
          onClose={close}
          onConfirm={() => rotate(action.key)}
        >
          <Field label="La clave anterior dejará de funcionar">
            <Select value={grace} onChange={(event) => setGrace(event.target.value)}>
              <option value="0">Ahora mismo</option>
              <option value="1">Dentro de 1 hora</option>
              <option value="24">Dentro de 24 horas</option>
              <option value="168">Dentro de 7 días</option>
            </Select>
          </Field>
        </ConfirmDialog>
      )}
      {action?.type === 'revoke' && (
        <ConfirmDialog
          title={`Revocar «${action.key.name}»`}
          confirmLabel="Revocar"
          onClose={close}
          onConfirm={() => {
            write.mutate({ path: `/api-keys/${action.key.id}/revoke`, method: 'POST' });
            close();
          }}
        >
          <p>Quien la use perderá el acceso al momento. No se puede deshacer.</p>
        </ConfirmDialog>
      )}
      {secret && <SecretDialog secret={secret} onClose={() => setSecret(null)} />}
    </section>
  );
}
