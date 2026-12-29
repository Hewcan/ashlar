import type { Task, TaskCreate, TaskSummary } from '@ashlar/shared';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage } from '../../lib/api.ts';
import { t } from '../../lib/i18n.ts';
import { keys, useApiMutation } from '../../lib/queries.ts';
import { Button, ErrorText, Input } from '../ui.tsx';

export function QuickCreate({
  board,
  where,
  values,
  visible,
}: {
  board: string;
  /** Name of the column or section, for the accessible labels. */
  where: string;
  values: Pick<TaskCreate, 'status' | 'sprint' | 'labels' | 'assignee'>;
  /** Whether the current filters show a task. Without it, all of them are shown. */
  visible?: (task: TaskSummary) => boolean;
}) {
  const create = useApiMutation<Task>([keys.tasks(board), keys.boards, keys.sprints(board)]);
  // Only a task that was hidden when created: filtering later must not bring the notice back.
  const [hidden, setHidden] = useState<Task>();
  if (hidden && visible?.(hidden) !== false) setHidden(undefined);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const title = String(new FormData(form).get('title')).trim();
    if (!title || create.isPending) return;
    setHidden(undefined);
    create.mutate(
      { path: '/tasks', method: 'POST', body: { board, title, ...values } },
      {
        onSuccess: (task) => {
          form.reset();
          if (visible?.(task) === false) setHidden(task);
        },
      },
    );
  }

  return (
    <form onSubmit={submit} className="space-y-1">
      <div className="flex gap-1">
        <Input
          name="title"
          maxLength={250}
          placeholder={t.board.newTask}
          aria-label={t.board.newTaskIn(where)}
        />
        <Button type="submit" aria-label={t.board.createTaskIn(where)} disabled={create.isPending}>
          <Plus size={16} aria-hidden />
        </Button>
      </div>
      <output className="block text-xs text-muted">
        {hidden && t.board.createdHidden(hidden.key)}
      </output>
      <ErrorText>{create.error && errorMessage(create.error)}</ErrorText>
    </form>
  );
}
