import type { Task } from '@ashlar/shared';
import { Pencil } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { useDraft } from '../../lib/drafts.ts';
import { t } from '../../lib/i18n.ts';
import { Markdown } from '../markdown.tsx';
import { Button, Input, Textarea } from '../ui.tsx';
import type { UpdateTask } from './use-task.ts';

// Stable identity: React only calls it when the node appears.
const focusOnMount = (node: HTMLElement | null) => node?.focus();

function ChangedNotice({ current }: { current: string }) {
  return (
    <div role="alert" className="space-y-1 rounded-lg border border-danger/40 p-2">
      <p className="text-danger">{t.task.changed}</p>
      <p className="max-h-32 overflow-y-auto whitespace-pre-wrap text-muted">
        {current || t.common.empty}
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
        aria-label={t.common.title}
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
            {t.task.saveTitle}
          </Button>
          <Button onClick={discard}>{t.task.discard}</Button>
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
    <section aria-label={t.common.description} className="space-y-2">
      <div className="flex items-center gap-2">
        <h3 className="mr-auto font-medium">{t.common.description}</h3>
        {!editing && (
          <Button variant="ghost" onClick={() => setOpened(true)}>
            <Pencil size={14} aria-hidden /> {t.common.edit}
          </Button>
        )}
      </div>
      {editing ? (
        <form onSubmit={save} className="space-y-2">
          <Textarea
            aria-label={t.task.descriptionInMarkdown}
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
              {t.common.save}
            </Button>
            <Button onClick={stop}>{t.common.cancel}</Button>
          </div>
        </form>
      ) : task.description ? (
        <Markdown>{task.description}</Markdown>
      ) : (
        <p className="text-muted">{t.task.noDescription}</p>
      )}
    </section>
  );
}
