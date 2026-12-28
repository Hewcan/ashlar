import type { Task } from '@ashlar/shared';
import { Pencil } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { useDraft } from '../../lib/drafts.ts';
import { Markdown } from '../markdown.tsx';
import { Button, Input, Textarea } from '../ui.tsx';
import type { UpdateTask } from './use-task.ts';

// Stable identity: React only calls it when the node appears.
const focusOnMount = (node: HTMLElement | null) => node?.focus();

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
  const { value, dirty, changedElsewhere, edit, discard, sent } = useDraft(
    `title:${task.key}`,
    task.title,
  );

  function save(event: FormEvent) {
    event.preventDefault();
    const title = value.trim();
    // Not a mutate() callback: those are skipped if the dialog closes meanwhile.
    if (dirty && title) {
      update.mutateAsync({ title }).then(
        () => sent(value, title),
        () => {},
      );
    }
  }

  return (
    <form onSubmit={save} className="space-y-2">
      <Input
        aria-label="Título"
        required
        maxLength={250}
        className="!text-lg font-medium"
        value={value}
        onChange={(event) => edit(event.target.value)}
      />
      {changedElsewhere && <ChangedNotice current={task.title} />}
      {dirty && (
        <div className="flex gap-2">
          <Button type="submit" variant="primary" disabled={update.isPending}>
            Guardar título
          </Button>
          <Button onClick={discard}>Descartar</Button>
        </div>
      )}
    </form>
  );
}

export function DescriptionSection({ task, update }: { task: Task; update: UpdateTask }) {
  const { value, dirty, changedElsewhere, edit, discard, sent } = useDraft(
    `description:${task.key}`,
    task.description,
  );
  const [opened, setOpened] = useState(false);
  const editing = opened || dirty;

  function stop() {
    discard();
    setOpened(false);
  }

  function save(event: FormEvent) {
    event.preventDefault();
    if (!dirty) return stop();
    update.mutateAsync({ description: value }).then(
      () => sent(value, value) && setOpened(false),
      () => {},
    );
  }

  return (
    <section aria-label="Descripción" className="space-y-2">
      <div className="flex items-center gap-2">
        <h3 className="mr-auto font-medium">Descripción</h3>
        {!editing && (
          <Button variant="ghost" onClick={() => setOpened(true)}>
            <Pencil size={14} aria-hidden /> Editar
          </Button>
        )}
      </div>
      {editing ? (
        <form onSubmit={save} className="space-y-2">
          <Textarea
            aria-label="Descripción en Markdown"
            rows={10}
            ref={focusOnMount}
            maxLength={100_000}
            value={value}
            onChange={(event) => {
              // A restored draft may stop being one: the editor must stay open.
              setOpened(true);
              edit(event.target.value);
            }}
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
