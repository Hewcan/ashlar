import type { Board } from '@ashlar/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { errorMessage } from '../../lib/api.ts';
import { t } from '../../lib/i18n.ts';
import { keys, useApiMutation } from '../../lib/queries.ts';
import { Button, ConfirmDialog, ErrorText, Field, Input } from '../ui.tsx';

export function ArchiveSettings({ board }: { board: Board }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const archive = useApiMutation([keys.board(board.key), keys.boards]);
  const remove = useApiMutation([keys.boards]);
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');
  const path = `/boards/${board.key}`;
  const error = archive.error ?? remove.error;

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-medium">
        {board.archived ? t.boards.archivedBoard : t.boards.archive}
      </h2>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={archive.isPending}
          onClick={() =>
            archive.mutate({ path, method: 'PATCH', body: { archived: !board.archived } })
          }
        >
          {board.archived ? t.boards.unarchive : t.boards.archiveBoard}
        </Button>
        {board.archived && (
          <Button variant="danger" onClick={() => setConfirming(true)}>
            {t.boards.deleteBoard}
          </Button>
        )}
      </div>
      <ErrorText>{error && errorMessage(error)}</ErrorText>
      {confirming && (
        <ConfirmDialog
          title={t.common.deleteItem(board.name)}
          confirmLabel={t.boards.deleteForever}
          disabled={typed !== board.key || remove.isPending}
          onClose={() => {
            setConfirming(false);
            setTyped('');
          }}
          onConfirm={() => {
            setConfirming(false);
            remove.mutate(
              { path, method: 'DELETE' },
              {
                onSuccess: async () => {
                  await navigate({ to: '/' });
                  queryClient.removeQueries({ queryKey: keys.board(board.key) });
                  queryClient.removeQueries({ queryKey: keys.tasks(board.key) });
                },
              },
            );
          }}
        >
          <p>{t.boards.deleteWarning}</p>
          <Field label={t.boards.typeToConfirm(board.key)}>
            <Input value={typed} onChange={(event) => setTyped(event.target.value)} />
          </Field>
        </ConfirmDialog>
      )}
    </section>
  );
}
