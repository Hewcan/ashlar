import type { ApiKey, ApiKeySecret } from '@ashlar/shared';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage } from '../../lib/api.ts';
import { t } from '../../lib/i18n.ts';
import { agentsQuery, apiKeysQuery, boardsQuery, useApiMutation } from '../../lib/queries.ts';
import { formatDate } from '../../lib/text.ts';
import { SecretDialog } from '../secret-dialog.tsx';
import { Button, ConfirmDialog, Dialog, ErrorText, Field, Input, Select } from '../ui.tsx';

const ScopeOptions = () =>
  Object.entries(t.keySettings.scopes).map(([value, label]) => (
    <option key={value} value={value}>
      {label}
    </option>
  ));

function accessText({ allBoards, boards }: ApiKey): string {
  const { scopes, otherBoards, allBoards: all } = t.keySettings;
  const parts = boards.map(({ board, scope }) => `${board}: ${scopes[scope]}`);
  if (allBoards) parts.unshift(`${parts.length ? otherBoards : all}: ${scopes[allBoards]}`);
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
    <Dialog title={current ? t.common.editItem(current.name) : t.keySettings.new} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label={t.common.name}>
          <Input name="name" required maxLength={80} defaultValue={current?.name} />
        </Field>
        <Field label={t.common.agent} hint={t.keySettings.agentHint}>
          <Select name="agent" defaultValue={current?.agent?.slug ?? ''}>
            <option value="">{t.keySettings.noAgent}</option>
            {agents.data.map((agent) => (
              <option key={agent.id} value={agent.slug}>
                {agent.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t.keySettings.allAccess} hint={t.keySettings.allAccessHint}>
          <Select name="all" defaultValue={current?.allBoards ?? ''}>
            <option value="">{t.keySettings.noAccess}</option>
            <ScopeOptions />
          </Select>
        </Field>
        <fieldset className="space-y-2">
          <legend className="mb-1.5 font-medium">{t.keySettings.boardAccess}</legend>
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
                <option value="">{t.keySettings.general}</option>
                <ScopeOptions />
              </Select>
            </label>
          ))}
        </fieldset>
        <Field label={t.keySettings.expiry}>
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
          {current ? t.common.save : t.keySettings.create}
        </Button>
      </form>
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
        <h2 className="text-lg font-medium">{t.common.apiKeys}</h2>
        <Button variant="primary" onClick={() => setAction({ type: 'create' })}>
          <Plus size={16} aria-hidden /> {t.keySettings.new}
        </Button>
      </div>
      <p className="text-muted">
        {t.keySettings.intro}{' '}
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
                    ? t.keySettings.lastUsed(formatDate(key.lastUsedAt), key.lastUsedIp ?? '?')
                    : t.keySettings.unused}
                  {key.expiresAt &&
                    ` · ${t.keySettings[expired ? 'expired' : 'expires'](formatDate(key.expiresAt))}`}
                </p>
              </div>
              {key.revokedAt ? (
                <span className="text-xs text-muted">{t.keySettings.revoked}</span>
              ) : (
                <div className="flex gap-1">
                  <Button variant="ghost" onClick={() => setAction({ type: 'edit', key })}>
                    {t.common.edit}
                  </Button>
                  <Button variant="ghost" onClick={() => setAction({ type: 'rotate', key })}>
                    {t.keySettings.rotate}
                  </Button>
                  <Button variant="danger" onClick={() => setAction({ type: 'revoke', key })}>
                    {t.keySettings.revoke}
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
          title={t.keySettings.rotateTitle(action.key.name)}
          confirmLabel={t.keySettings.rotate}
          onClose={close}
          onConfirm={() => rotate(action.key)}
        >
          <Field label={t.keySettings.grace}>
            <Select value={grace} onChange={(event) => setGrace(event.target.value)}>
              <option value="0">{t.keySettings.graceNow}</option>
              <option value="1">{t.keySettings.grace1h}</option>
              <option value="24">{t.keySettings.grace24h}</option>
              <option value="168">{t.keySettings.grace7d}</option>
            </Select>
          </Field>
        </ConfirmDialog>
      )}
      {action?.type === 'revoke' && (
        <ConfirmDialog
          title={t.keySettings.revokeTitle(action.key.name)}
          confirmLabel={t.keySettings.revoke}
          onClose={close}
          onConfirm={() => {
            write.mutate({ path: `/api-keys/${action.key.id}/revoke`, method: 'POST' });
            close();
          }}
        >
          <p>{t.keySettings.revokeWarning}</p>
        </ConfirmDialog>
      )}
      {secret && (
        <SecretDialog
          title={t.keySettings.saveSecret}
          label={t.common.apiKey}
          secret={secret}
          onClose={() => setSecret(null)}
        >
          <p>{t.keySettings.secretHint}</p>
        </SecretDialog>
      )}
    </section>
  );
}
