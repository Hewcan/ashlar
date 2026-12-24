import type { Task } from '@ashlar/shared';
import { Pencil } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { Markdown } from '../markdown.tsx';
import { Button, Input, Textarea } from '../ui.tsx';
import type { UpdateTask } from './use-task.ts';

// Stable identity: React only calls it when the node appears.
const focusOnMount = (node: HTMLElement | null) => node?.focus();

/**
 * Local copy of a text being edited. `base` is what the user started from, to
 * tell them when somebody else changed it meanwhile.
 */
function useDraft(current: string) {
  const [draft, setDraft] = useState<{ base: string; value: string } | null>(null);
  return {
    draft,
    changedElsewhere: draft !== null && draft.base !== current,
    start: () => setDraft({ base: current, value: current }),
    edit: (value: string) => setDraft((previous) => previous && { ...previous, value }),
    stop: () => setDraft(null),
  };
}

function ChangedNotice({ current }: { current: string }) {
  return (
    <div role="alert" className="space-y-1 rounded-lg border border-danger/40 p-2">
      <p className="text-danger">
        Este texto ha cambiado mientras lo editabas. Si guardas, sustituirás la versión actual:
      </p>
      <p className="max-h-32 overflow-y-auto whitespace-pre-wrap text-muted">
        {current || 'vacío'}
      </p>
    </div>
  );
}

export function TitleField({ task, update }: { task: Task; update: UpdateTask }) {
  const { draft, changedElsewhere, start, edit, stop } = useDraft(task.title);
  const dirty = draft !== null && draft.value !== draft.base;

  function save(event: FormEvent) {
    event.preventDefault();
    const title = draft?.value.trim();
    if (title) update.mutate({ title }, { onSuccess: stop });
  }

  return (
    <form onSubmit={save} className="space-y-2">
      <Input
        aria-label="Título"
        required
        maxLength={250}
        className="!text-lg font-medium"
        value={draft?.value ?? task.title}
        onFocus={() => draft ?? start()}
        onBlur={() => !dirty && stop()}
        onChange={(event) => edit(event.target.value)}
      />
      {changedElsewhere && <ChangedNotice current={task.title} />}
      {dirty && (
        <div className="flex gap-2">
          <Button type="submit" variant="primary" disabled={update.isPending}>
            Guardar título
          </Button>
          <Button onClick={stop}>Descartar</Button>
        </div>
      )}
    </form>
  );
}

export function DescriptionSection({ task, update }: { task: Task; update: UpdateTask }) {
  const { draft, changedElsewhere, start, edit, stop } = useDraft(task.description);

  function save(event: FormEvent) {
    event.preventDefault();
    if (draft) update.mutate({ description: draft.value }, { onSuccess: stop });
  }

  return (
    <section aria-label="Descripción" className="space-y-2">
      <div className="flex items-center gap-2">
        <h3 className="mr-auto font-medium">Descripción</h3>
        {!draft && (
          <Button variant="ghost" onClick={start}>
            <Pencil size={14} aria-hidden /> Editar
          </Button>
        )}
      </div>
      {draft ? (
        <form onSubmit={save} className="space-y-2">
          <Textarea
            aria-label="Descripción en Markdown"
            rows={10}
            ref={focusOnMount}
            maxLength={100_000}
            value={draft.value}
            onChange={(event) => edit(event.target.value)}
          />
          {changedElsewhere && <ChangedNotice current={task.description} />}
          <div className="flex gap-2">
            <Button type="submit" variant="primary" disabled={update.isPending}>
              Guardar
            </Button>
            <Button onClick={stop}>Cancelar</Button>
          </div>
        </form>
      ) : task.description ? (
        <Markdown>{task.description}</Markdown>
      ) : (
        <p className="text-muted">Sin descripción.</p>
      )}
    </section>
  );
}
