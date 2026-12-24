import { WEBHOOK_EVENTS } from '@ashlar/shared';
import type { WebhookEvent } from '@ashlar/shared';
import { useQuery } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { apiKeysQuery } from '../../lib/queries.ts';
import { cleanRule, EVENT_LABELS, hasStatusFields, hasTaskFields } from '../../lib/webhooks.ts';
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
        {missing && <option value={value}>No disponible</option>}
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
      <legend className="px-1 font-medium">Regla {index + 1}</legend>
      <Field label="Evento">
        <Select
          value={rule.event}
          onChange={(event) => set({ event: event.target.value as WebhookEvent })}
        >
          {WEBHOOK_EVENTS.map((event) => (
            <option key={event} value={event}>
              {EVENT_LABELS[event]}
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        {hasStatusFields(rule.event) && (
          <>
            <Condition
              label="Desde"
              any="Cualquier estado"
              value={rule.fromStatusId}
              options={statuses}
              onChange={(fromStatusId) => set({ fromStatusId })}
            />
            <Condition
              label="Hasta"
              any="Cualquier estado"
              value={rule.toStatusId}
              options={statuses}
              onChange={(toStatusId) => set({ toStatusId })}
            />
          </>
        )}
        {hasTaskFields(rule.event) && (
          <>
            <Condition
              label="Etiqueta"
              any="Cualquiera"
              value={rule.labelId}
              options={[...names.labels]}
              onChange={(labelId) => set({ labelId })}
            />
            <Condition
              label="Responsable"
              any="Cualquiera"
              value={rule.assignee}
              options={[...names.assignees]}
              onChange={(assignee) => set({ assignee })}
            />
          </>
        )}
      </div>
      <Condition
        label="Ignorar cambios de esta API key"
        any="Ninguna"
        hint="Evita bucles: elige la clave con la que n8n escribe en Ashlar."
        value={rule.ignoreApiKeyId}
        options={(apiKeys.data ?? [])
          .filter((key) => !key.revokedAt)
          .map((key) => [key.id, key.name])}
        onChange={(ignoreApiKeyId) => set({ ignoreApiKeyId })}
      />
      <Button variant="ghost" onClick={onRemove}>
        <Trash2 size={16} aria-hidden /> Quitar regla {index + 1}
      </Button>
    </fieldset>
  );
}
