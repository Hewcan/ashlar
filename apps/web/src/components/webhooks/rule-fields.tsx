import { WEBHOOK_EVENTS } from '@ashlar/shared';
import type { WebhookEvent } from '@ashlar/shared';
import { useQuery } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { t } from '../../lib/i18n.ts';
import { apiKeysQuery } from '../../lib/queries.ts';
import { cleanRule, hasStatusFields, hasTaskFields } from '../../lib/webhooks.ts';
import type { RuleDraft, RuleNames } from '../../lib/webhooks.ts';
import { Button, Field, Select } from '../ui.tsx';

function Condition({
  label,
  any,
  value,
  options,
  hint,
  onChange,
}: {
  label: string;
  any: string;
  value: string | null;
  options: [string, string][];
  hint?: string;
  onChange: (value: string | null) => void;
}) {
  // A stored value that is gone or revoked must not look like "any".
  const missing = value !== null && !options.some(([id]) => id === value);
  return (
    <Field label={label} hint={hint}>
      <Select value={value ?? ''} onChange={(event) => onChange(event.target.value || null)}>
        <option value="">{any}</option>
        {options.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
        {missing && <option value={value}>{t.webhooks.unavailable}</option>}
      </Select>
    </Field>
  );
}

export function RuleFields({
  index,
  rule,
  names,
  onChange,
  onRemove,
}: {
  index: number;
  rule: RuleDraft;
  names: RuleNames;
  onChange: (rule: RuleDraft) => void;
  onRemove: () => void;
}) {
  const apiKeys = useQuery(apiKeysQuery);
  const set = (change: Partial<RuleDraft>) => onChange(cleanRule({ ...rule, ...change }));
  const statuses = [...names.statuses];

  return (
    <fieldset className="space-y-3 rounded-lg border border-border p-3">
      <legend className="px-1 font-medium">{t.webhooks.rule(index + 1)}</legend>
      <Field label={t.webhooks.event}>
        <Select
          value={rule.event}
          onChange={(event) => set({ event: event.target.value as WebhookEvent })}
        >
          {WEBHOOK_EVENTS.map((event) => (
            <option key={event} value={event}>
              {t.webhooks.events[event]}
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        {hasStatusFields(rule.event) && (
          <>
            <Condition
              label={t.webhooks.from}
              any={t.webhooks.anyStatus}
              value={rule.fromStatusId}
              options={statuses}
              onChange={(fromStatusId) => set({ fromStatusId })}
            />
            <Condition
              label={t.webhooks.to}
              any={t.webhooks.anyStatus}
              value={rule.toStatusId}
              options={statuses}
              onChange={(toStatusId) => set({ toStatusId })}
            />
          </>
        )}
        {hasTaskFields(rule.event) && (
          <>
            <Condition
              label={t.webhooks.label}
              any={t.webhooks.any}
              value={rule.labelId}
              options={[...names.labels]}
              onChange={(labelId) => set({ labelId })}
            />
            <Condition
              label={t.common.assignee}
              any={t.webhooks.any}
              value={rule.assignee}
              options={[...names.assignees]}
              onChange={(assignee) => set({ assignee })}
            />
          </>
        )}
      </div>
      <Condition
        label={t.webhooks.ignoreKey}
        any={t.webhooks.noKey}
        hint={t.webhooks.ignoreKeyHint}
        value={rule.ignoreApiKeyId}
        options={(apiKeys.data ?? [])
          .filter((key) => !key.revokedAt)
          .map((key) => [key.id, key.name])}
        onChange={(ignoreApiKeyId) => set({ ignoreApiKeyId })}
      />
      <Button variant="ghost" onClick={onRemove}>
        <Trash2 size={16} aria-hidden /> {t.webhooks.removeRule(index + 1)}
      </Button>
    </fieldset>
  );
}
