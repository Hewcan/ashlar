import { useQuery } from '@tanstack/react-query';
import type { FormEvent } from 'react';
import { errorMessage } from '../../lib/api.ts';
import { t } from '../../lib/i18n.ts';
import { agentsQuery, useApiMutation } from '../../lib/queries.ts';
import { Button, ErrorText, Input } from '../ui.tsx';

export function Agents() {
  const agents = useQuery(agentsQuery);
  const create = useApiMutation([['agents']]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    create.mutate({ path: '/agents', method: 'POST', body }, { onSuccess: () => form.reset() });
  }

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-medium">{t.common.agents}</h2>
      <ul className="flex flex-wrap gap-2">
        {agents.data?.map((agent) => (
          <li key={agent.id} className="rounded-lg border border-border bg-surface px-3 py-1.5">
            {agent.name} <span className="text-xs text-muted">{agent.slug}</span>
          </li>
        ))}
      </ul>
      <form onSubmit={submit} className="flex flex-wrap gap-2">
        <Input
          name="name"
          required
          maxLength={80}
          placeholder={t.common.name}
          aria-label={t.agentSettings.name}
          className="sm:!w-48"
        />
        <Input
          name="slug"
          required
          pattern="[a-z0-9][a-z0-9\-]*"
          maxLength={40}
          placeholder={t.agentSettings.slugPlaceholder}
          title={t.agentSettings.slugHint}
          aria-label={t.agentSettings.slug}
          className="sm:!w-48"
        />
        <Button type="submit" disabled={create.isPending}>
          {t.agentSettings.add}
        </Button>
      </form>
      <ErrorText>{create.error && errorMessage(create.error)}</ErrorText>
    </section>
  );
}
