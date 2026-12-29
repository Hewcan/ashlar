import { MERGE_STATUSES, PRIORITIES } from '@ashlar/shared';
import type { Board, MergeStatus, Priority, Task } from '@ashlar/shared';
import { useQuery } from '@tanstack/react-query';
import { Check, Copy, ExternalLink, X } from 'lucide-react';
import { useId, useState } from 'react';
import type { ComponentProps, KeyboardEvent } from 'react';
import { t } from '../../lib/i18n.ts';
import { fold } from '../../lib/order.ts';
import { agentsQuery, sprintsQuery } from '../../lib/queries.ts';
import { actorText, formatDate } from '../../lib/text.ts';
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

// The ARIA combobox pattern: <datalist> cannot be styled and some mobile browsers ignore it.
/* oxlint-disable jsx-a11y/prefer-tag-over-role */
function Labels({ task, board, update }: { task: Task; board: Board; update: UpdateTask }) {
  const names = task.labels.map((label) => label.name);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listId = useId();
  const options = board.labels.filter(
    (label) => !names.includes(label.name) && fold(label.name).includes(fold(text.trim())),
  );
  const expanded = open && options.length > 0;
  const chosen = expanded ? options[active] : undefined;

  function close() {
    setOpen(false);
    setActive(-1);
  }

  function add(value: string) {
    const name = value.trim();
    if (!name) return;
    if (!names.some((item) => item.toLowerCase() === name.toLowerCase())) {
      update.mutate({ labels: [...names, name] });
    }
    setText('');
    close();
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape' && expanded) {
      // Closes the list, not the dialog around it.
      event.preventDefault();
      close();
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && options.length > 0) {
      event.preventDefault();
      const last = options.length - 1;
      setOpen(true);
      if (event.key === 'ArrowDown') setActive(active >= last ? 0 : active + 1);
      else setActive(active <= 0 ? last : active - 1);
    }
  }

  return (
    <div className="space-y-1.5">
      <span className="block font-medium">{t.common.labels}</span>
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
              aria-label={t.task.removeLabel(label.name)}
              className="grid size-9 place-items-center"
              onClick={() => update.mutate({ labels: names.filter((name) => name !== label.name) })}
            >
              <X size={14} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <form
        className="relative"
        onSubmit={(event) => {
          event.preventDefault();
          add(chosen?.name ?? text);
        }}
      >
        <Input
          role="combobox"
          aria-expanded={expanded}
          aria-controls={expanded ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={chosen && `${listId}-${chosen.id}`}
          autoComplete="off"
          maxLength={40}
          placeholder={t.task.addLabelHint}
          aria-label={t.task.addLabel}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onClick={() => setOpen(true)}
          onBlur={close}
          onKeyDown={onKeyDown}
        />
        {expanded && (
          <div
            id={listId}
            role="listbox"
            tabIndex={-1}
            aria-label={t.common.labels}
            // The text box keeps the focus, also while using the scrollbar.
            onMouseDown={(event) => event.preventDefault()}
            className="absolute inset-x-0 z-10 mt-1 max-h-60 overflow-y-auto rounded-lg border border-border bg-surface p-1 shadow-lg"
          >
            {options.map((label) => (
              <button
                key={label.id}
                id={`${listId}-${label.id}`}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={label === chosen}
                ref={label === chosen ? (item) => item?.scrollIntoView({ block: 'nearest' }) : null}
                onClick={() => add(label.name)}
                className="flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-border/60 aria-selected:bg-border/60 pointer-coarse:min-h-11"
              >
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{ background: label.color }}
                />
                <span className="min-w-0 break-words">{label.name}</span>
              </button>
            ))}
          </div>
        )}
      </form>
    </div>
  );
}

/* oxlint-enable jsx-a11y/prefer-tag-over-role */

function Branch({ task, update }: { task: Task; update: UpdateTask }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    // The clipboard is unavailable outside secure contexts.
    await navigator.clipboard?.writeText(task.suggestedBranch);
    setCopied(Boolean(navigator.clipboard));
  }

  return (
    <div className="space-y-1.5">
      <Field label={t.common.branch}>
        <CommitInput
          value={task.branch ?? ''}
          maxLength={250}
          onCommit={(branch) => update.mutate({ branch: branch || null })}
        />
      </Field>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 text-xs break-all text-muted">{task.suggestedBranch}</code>
        <Button variant="ghost" aria-label={t.task.copySuggestedBranch} onClick={() => void copy()}>
          {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
          <span aria-live="polite">{copied ? t.common.copied : t.common.copy}</span>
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
    [t.task.created, task.createdAt],
    [t.common.updated, task.updatedAt],
    [t.task.started, task.startedAt],
    [t.task.finished, task.doneAt],
  ] as const;

  return (
    <div className="space-y-4">
      <Field label={t.common.status}>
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
        <Field label={t.common.sprint}>
          <Select
            value={task.sprint?.id ?? ''}
            onChange={(event) => update.mutate({ sprint: event.target.value || null })}
          >
            <option value="">{t.common.backlog}</option>
            <option value={active?.id ?? 'active'}>
              {t.task.active}
              {active && `: ${active.name}`}
            </option>
            <option value={next?.id ?? 'next'}>
              {t.task.next}
              {next && `: ${next.name}`}
            </option>
            {/* A finished task may still belong to a closed sprint. */}
            {task.sprint && ![active?.id, next?.id].includes(task.sprint.id) && (
              <option value={task.sprint.id} disabled>
                {task.sprint.name}
              </option>
            )}
          </Select>
        </Field>
      )}
      <Field label={t.common.priority}>
        <Select
          value={task.priority}
          onChange={(event) => update.mutate({ priority: event.target.value as Priority })}
        >
          {PRIORITIES.map((priority) => (
            <option key={priority} value={priority}>
              {t.priorities[priority]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t.common.assignee}>
        <Select
          value={task.assignee?.slug ?? ''}
          onChange={(event) => update.mutate({ assignee: event.target.value || null })}
        >
          <option value="">{t.common.unassigned}</option>
          <option value="user">
            {task.assignee?.type === 'user' ? task.assignee.name : t.common.me}
          </option>
          {agents.data?.map((agent) => (
            <option key={agent.id} value={agent.slug}>
              {agent.name}
            </option>
          ))}
        </Select>
      </Field>
      <Labels task={task} board={board} update={update} />
      <Field label={t.common.estimate}>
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
        <Field label={t.task.prUrl}>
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
            {t.task.openPr} <ExternalLink size={14} aria-hidden />
          </a>
        )}
      </div>
      <Field label={t.common.mergeStatus}>
        <Select
          value={task.mergeStatus}
          onChange={(event) => update.mutate({ mergeStatus: event.target.value as MergeStatus })}
        >
          {MERGE_STATUSES.map((status) => (
            <option key={status} value={status}>
              {t.mergeStatuses[status]}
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
          <dt>{t.task.author}</dt>
          <dd>{actorText(task.createdBy)}</dd>
        </div>
      </dl>
    </div>
  );
}
