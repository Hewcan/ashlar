import type { Board } from '@ashlar/shared';
import { useQuery } from '@tanstack/react-query';
import { errorMessage } from '../../lib/api.ts';
import { t } from '../../lib/i18n.ts';
import { keys, trashQuery, useApiMutation } from '../../lib/queries.ts';
import { Button, ErrorText } from '../ui.tsx';

export function TrashSettings({ board }: { board: Board }) {
  const trash = useQuery(trashQuery(board.key));
  const restore = useApiMutation([keys.tasks(board.key), keys.boards, keys.sprints(board.key)]);
  const error = trash.error ?? restore.error;

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-medium">{t.task.trash}</h2>
      {trash.data?.length === 0 && <p className="text-muted">{t.task.trashEmpty}</p>}
      <ul className="space-y-2">
        {trash.data?.map((task) => (
          <li key={task.id} className="flex items-center gap-2">
            <p className="min-w-0 flex-1 break-words">
              <span className="text-muted">{task.key}</span> <span>{task.title}</span>
            </p>
            <Button
              aria-label={t.task.restoreItem(task.key)}
              disabled={restore.isPending}
              onClick={() => restore.mutate({ path: `/tasks/${task.key}/restore`, method: 'POST' })}
            >
              {t.task.restore}
            </Button>
          </li>
        ))}
      </ul>
      <ErrorText>{error && errorMessage(error)}</ErrorText>
    </section>
  );
}
