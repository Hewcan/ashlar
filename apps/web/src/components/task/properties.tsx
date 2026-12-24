import { MERGE_STATUSES, PRIORITIES } from '@ashlar/shared';
import type { Board, MergeStatus, Priority, Task } from '@ashlar/shared';
import { useQuery } from '@tanstack/react-query';
import { Check, Copy, ExternalLink, X } from 'lucide-react';
import { useState } from 'react';
import type { ComponentProps, FormEvent } from 'react';
import { agentsQuery, sprintsQuery } from '../../lib/queries.ts';
import { actorText, formatDate, MERGE_LABELS, PRIORITY_LABELS } from '../../lib/text.ts';
import { Button, Field, Input, Select } from '../ui.tsx';
import type { UpdateTask } from './use-task.ts';

/** Saves on blur or Enter. Remounts when the server value changes. */
function CommitInput({
  value,
  onCommit,
  ...props
}: Omit<ComponentProps<'input'>, 'value'> & {
  value: string;
  onCommit: (value: string) => void;
}) {
  return (
    <Input
      key={value}
      defaultValue={value}
      onBlur={(event) => {
        const input = event.target;
        if (!input.reportValidity()) return;
        if (input.value.trim() !== value) onCommit(input.value.trim());
      }}
      onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
      {...props}
    />
  );
}

function Labels({ task, board, update }: { task: Task; board: Board; update: UpdateTask }) {
  const names = task.labels.map((label) => label.name);

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = String(new FormData(form).get('label')).trim();
    if (!name) return;
    if (!names.some((item) => item.toLowerCase() === name.toLowerCase())) {
      update.mutate({ labels: [...names, name] });
    }
    form.reset();
  }

  return (
    <div className="space-y-1.5">
      <span className="block font-medium">Etiquetas</span>
      <ul className="flex flex-wrap gap-1">
        {task.labels.map((label) => (
          <li
            key={label.id}
            className="flex items-center gap-1 rounded-lg border border-border pl-2"
          >
            <span className="size-2 rounded-full" style={{ background: label.color }} />
            {label.name}
            <button
              type="button"
              aria-label={`Quitar etiqueta ${label.name}`}
              className="grid size-9 place-items-center"
              onClick={() => update.mutate({ labels: names.filter((name) => name !== label.name) })}
            >
              <X size={14} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <form onSubmit={add}>
        <Input
          name="label"
          list="task-labels"
          maxLength={40}
          placeholder="Añadir y pulsar Intro"
          aria-label="Añadir etiqueta"
        />
        <datalist id="task-labels">
          {board.labels
            .filter((label) => !names.includes(label.name))
            .map((label) => (
              <option key={label.id} value={label.name}>
                {label.name}
              </option>
            ))}
        </datalist>
      </form>
    </div>
  );
}

function Branch({ task, update }: { task: Task; update: UpdateTask }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    // The clipboard is unavailable outside secure contexts.
    await navigator.clipboard?.writeText(task.suggestedBranch);
    setCopied(Boolean(navigator.clipboard));
  }

  return (
    <div className="space-y-1.5">
      <Field label="Rama">
        <CommitInput
          value={task.branch ?? ''}
          maxLength={250}
          onCommit={(branch) => update.mutate({ branch: branch || null })}
        />
      </Field>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 text-xs break-all text-muted">{task.suggestedBranch}</code>
        <Button variant="ghost" aria-label="Copiar rama sugerida" onClick={() => void copy()}>
          {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
          <span aria-live="polite">{copied ? 'Copiada' : 'Copiar'}</span>
        </Button>
      </div>
    </div>
  );
}

export function Properties({
  task,
  board,
  update,
}: {
  task: Task;
  board: Board;
  update: UpdateTask;
}) {
  const agents = useQuery(agentsQuery);
  const sprints = useQuery({ ...sprintsQuery(board.key), enabled: board.sprintsEnabled });
  const active = sprints.data?.find((sprint) => sprint.status === 'active');
  const next = sprints.data?.find((sprint) => sprint.status === 'planned');
  const dates = [
    ['Creada', task.createdAt],
    ['Actualizada', task.updatedAt],
    ['Empezada', task.startedAt],
    ['Terminada', task.doneAt],
  ] as const;

  return (
    <div className="space-y-4">
      <Field label="Estado">
        <Select
          value={task.status.id}
          onChange={(event) => update.mutate({ status: event.target.value })}
        >
          {board.statuses.map((status) => (
            <option key={status.id} value={status.id}>
              {status.name}
            </option>
          ))}
        </Select>
      </Field>
      {board.sprintsEnabled && (
        <Field label="Sprint">
          <Select
            value={task.sprint?.id ?? ''}
            onChange={(event) => update.mutate({ sprint: event.target.value || null })}
          >
            <option value="">Backlog</option>
            <option value={active?.id ?? 'active'}>Activo{active && `: ${active.name}`}</option>
            <option value={next?.id ?? 'next'}>Próximo{next && `: ${next.name}`}</option>
            {/* A finished task may still belong to a closed sprint. */}
            {task.sprint && ![active?.id, next?.id].includes(task.sprint.id) && (
              <option value={task.sprint.id} disabled>
                {task.sprint.name}
              </option>
            )}
          </Select>
        </Field>
      )}
      <Field label="Prioridad">
        <Select
          value={task.priority}
          onChange={(event) => update.mutate({ priority: event.target.value as Priority })}
        >
          {PRIORITIES.map((priority) => (
            <option key={priority} value={priority}>
              {PRIORITY_LABELS[priority]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Responsable">
        <Select
          value={task.assignee?.slug ?? ''}
          onChange={(event) => update.mutate({ assignee: event.target.value || null })}
        >
          <option value="">Sin responsable</option>
          <option value="user">{task.assignee?.type === 'user' ? task.assignee.name : 'Yo'}</option>
          {agents.data?.map((agent) => (
            <option key={agent.id} value={agent.slug}>
              {agent.name}
            </option>
          ))}
        </Select>
      </Field>
      <Labels task={task} board={board} update={update} />
      <Field label="Estimación">
        <CommitInput
          type="number"
          min={0}
          max={999}
          step="any"
          value={task.estimate?.toString() ?? ''}
          onCommit={(value) => update.mutate({ estimate: value ? Number(value) : null })}
        />
      </Field>
      <Branch task={task} update={update} />
      <div className="space-y-1.5">
        <Field label="URL del PR">
          <CommitInput
            type="url"
            pattern="https?://.+"
            maxLength={500}
            value={task.prUrl ?? ''}
            onCommit={(prUrl) => update.mutate({ prUrl: prUrl || null })}
          />
        </Field>
        {task.prUrl && (
          <a
            href={task.prUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-9 items-center gap-1 text-accent-text underline"
          >
            Abrir PR <ExternalLink size={14} aria-hidden />
          </a>
        )}
      </div>
      <Field label="Estado de fusión">
        <Select
          value={task.mergeStatus}
          onChange={(event) => update.mutate({ mergeStatus: event.target.value as MergeStatus })}
        >
          {MERGE_STATUSES.map((status) => (
            <option key={status} value={status}>
              {MERGE_LABELS[status]}
            </option>
          ))}
        </Select>
      </Field>
      <dl className="space-y-1 text-xs text-muted">
        {dates.map(
          ([label, date]) =>
            date && (
              <div key={label} className="flex justify-between gap-2">
                <dt>{label}</dt>
                <dd>{formatDate(date)}</dd>
              </div>
            ),
        )}
        <div className="flex justify-between gap-2">
          <dt>Autor</dt>
          <dd>{actorText(task.createdBy)}</dd>
        </div>
      </dl>
    </div>
  );
}
