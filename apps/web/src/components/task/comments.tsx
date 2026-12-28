import type { Comment } from '@ashlar/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage } from '../../lib/api.ts';
import { useDraft, useKeptState } from '../../lib/drafts.ts';
import { commentsQuery, keys, POLL_MS, useApiMutation } from '../../lib/queries.ts';
import { actorText, formatDate } from '../../lib/text.ts';
import { Markdown } from '../markdown.tsx';
import { Button, ConfirmDialog, ErrorText, Textarea } from '../ui.tsx';

function CommentForm({
  draftKey,
  label,
  submitLabel,
  initial = '',
  pending,
  onSubmit,
  onClose,
}: {
  draftKey: string;
  label: string;
  submitLabel: string;
  initial?: string;
  pending: boolean;
  onSubmit: (body: string) => Promise<unknown>;
  /** Only when editing: the form for new comments is always there. */
  onClose?: () => void;
}) {
  const { value: body, edit, discard, sent } = useDraft(draftKey, initial);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!body.trim()) return;
    // Not a mutate() callback: those are skipped if the form disappears meanwhile.
    onSubmit(body).then(
      () => sent(body, onClose ? body : '') && onClose?.(),
      () => {},
    );
  }

  function cancel() {
    discard();
    onClose?.();
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <Textarea
        aria-label={label}
        placeholder="Escribe en Markdown…"
        rows={3}
        maxLength={50_000}
        value={body}
        onChange={(event) => edit(event.target.value)}
      />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={pending || !body.trim()}>
          {submitLabel}
        </Button>
        {onClose && <Button onClick={cancel}>Cancelar</Button>}
      </div>
    </form>
  );
}

export function Comments({ taskKey, board }: { taskKey: string; board: string }) {
  const comments = useQuery({ ...commentsQuery(taskKey), refetchInterval: POLL_MS });
  const write = useApiMutation([keys.comments(taskKey), keys.activity(taskKey), keys.tasks(board)]);
  const [editing, setEditing] = useKeptState<string>(`editing:${taskKey}`);
  const [deleting, setDeleting] = useState<Comment | null>(null);
  const path = `/tasks/${taskKey}/comments`;
  const error = comments.error ?? write.error;

  return (
    <div className="space-y-4">
      <ul className="space-y-3">
        {comments.data?.map((comment) => (
          <li key={comment.id} className="space-y-2 rounded-lg border border-border p-3">
            <p className="text-xs text-muted">
              {actorText(comment.author)} · {formatDate(comment.createdAt)}
              {comment.updatedAt && ' · editado'}
            </p>
            {editing === comment.id ? (
              <CommentForm
                draftKey={`comment:${comment.id}`}
                label="Editar comentario"
                submitLabel="Guardar"
                initial={comment.body}
                pending={write.isPending}
                onClose={() => setEditing(undefined)}
                onSubmit={(body) =>
                  write.mutateAsync({
                    path: `${path}/${comment.id}`,
                    method: 'PATCH',
                    body: { body },
                  })
                }
              />
            ) : (
              <>
                <Markdown>{comment.body}</Markdown>
                <div className="flex gap-1">
                  <Button variant="ghost" onClick={() => setEditing(comment.id)}>
                    Editar
                  </Button>
                  <Button variant="ghost" onClick={() => setDeleting(comment)}>
                    Borrar
                  </Button>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
      <ErrorText>{error && errorMessage(error)}</ErrorText>
      <CommentForm
        draftKey={`new-comment:${taskKey}`}
        label="Nuevo comentario"
        submitLabel="Comentar"
        pending={write.isPending}
        onSubmit={(body) => write.mutateAsync({ path, method: 'POST', body: { body } })}
      />
      {deleting && (
        <ConfirmDialog
          title="Borrar comentario"
          confirmLabel="Borrar"
          onClose={() => setDeleting(null)}
          onConfirm={() => {
            write.mutate({ path: `${path}/${deleting.id}`, method: 'DELETE' });
            setDeleting(null);
          }}
        >
          <p>Esta acción no se puede deshacer.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
