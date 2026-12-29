import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { errorMessage } from '../../lib/api.ts';
import { t } from '../../lib/i18n.ts';
import { boardQuery, keys, POLL_MS, taskQuery, useApiMutation } from '../../lib/queries.ts';
import { Button, ConfirmDialog, Dialog, ErrorText } from '../ui.tsx';
import { Comments } from './comments.tsx';
import { History } from './history.tsx';
import { Properties } from './properties.tsx';
import { DescriptionSection, TitleField } from './text-fields.tsx';
import { useUpdateTask } from './use-task.ts';

const TABS = ['comments', 'history'] as const;

export function TaskDialog({ taskKey }: { taskKey: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const key = taskKey.toUpperCase();
  const task = useQuery({ ...taskQuery(key), refetchInterval: POLL_MS });
  const board = useQuery({ ...boardQuery(task.data?.board ?? ''), enabled: !!task.data });
  const update = useUpdateTask(key);
  const remove = useApiMutation([keys.boards, ['tasks']]);
  const [tab, setTab] = useState<(typeof TABS)[number]>('comments');
  const [confirming, setConfirming] = useState(false);

  const close = () =>
    void navigate({
      to: '.',
      search: (previous) => ({ ...previous, task: undefined }),
      replace: true,
    });

  const error = task.error ?? board.error;

  return (
    <Dialog
      title={key}
      onClose={close}
      className="w-full max-w-4xl max-sm:!m-0 max-sm:!h-dvh max-sm:!max-h-dvh max-sm:!w-screen max-sm:!max-w-none max-sm:!rounded-none"
    >
      <ErrorText>{error && errorMessage(error)}</ErrorText>
      <ErrorText>{update.error && errorMessage(update.error)}</ErrorText>
      {task.data && board.data ? (
        <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_16rem]">
          <div className="min-w-0 space-y-5">
            <TitleField task={task.data} update={update} />
            <DescriptionSection task={task.data} update={update} />
            <div>
              <div
                role="tablist"
                aria-label={t.task.activity}
                className="flex border-b border-border"
              >
                {TABS.map((id) => (
                  <button
                    key={id}
                    id={`tab-${id}`}
                    type="button"
                    role="tab"
                    aria-selected={tab === id}
                    aria-controls="task-tabpanel"
                    onClick={() => setTab(id)}
                    className={`min-h-9 border-b-2 px-3 ${tab === id ? 'border-accent font-medium' : 'border-transparent text-muted'}`}
                  >
                    {t.task[id]}
                  </button>
                ))}
              </div>
              <div
                id="task-tabpanel"
                role="tabpanel"
                aria-labelledby={`tab-${tab}`}
                className="pt-3"
              >
                {tab === 'comments' ? (
                  <Comments taskKey={key} board={task.data.board} />
                ) : (
                  <History taskKey={key} />
                )}
              </div>
            </div>
          </div>
          <aside className="space-y-4">
            <Properties task={task.data} board={board.data} update={update} />
            <Button variant="danger" onClick={() => setConfirming(true)}>
              <Trash2 size={16} aria-hidden /> {t.task.delete}
            </Button>
            <ErrorText>{remove.error && errorMessage(remove.error)}</ErrorText>
          </aside>
        </div>
      ) : (
        !error && <p className="text-muted">{t.common.loading}</p>
      )}
      {confirming && (
        <ConfirmDialog
          title={t.common.deleteItem(key)}
          confirmLabel={t.common.delete}
          disabled={remove.isPending}
          onClose={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            remove.mutate(
              { path: `/tasks/${key}`, method: 'DELETE' },
              {
                onSuccess: () => {
                  queryClient.removeQueries({ queryKey: keys.task(key) });
                  close();
                },
              },
            );
          }}
        >
          <p>{t.task.deleteWarning}</p>
        </ConfirmDialog>
      )}
    </Dialog>
  );
}
