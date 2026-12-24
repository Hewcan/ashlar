import type { Comment } from '@ashlar/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage } from '../../lib/api.ts';
import { commentsQuery, keys, POLL_MS, useApiMutation } from '../../lib/queries.ts';
import { actorText, formatDate } from '../../lib/text.ts';
import { Markdown } from '../markdown.tsx';
import { Button, ConfirmDialog, ErrorText, Textarea } from '../ui.tsx';

function CommentForm({
  label,
  submitLabel,
  initial = '',
  pending,
  onSubmit,
  onCancel,
}: {
  label: string;
  submitLabel: string;
  initial?: string;
  pending: boolean;
  onSubmit: (body: string, done: () => void) => void;
  onCancel?: () => void;
}) {
  const [body, setBody] = useState(initial);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (body.trim()) onSubmit(body, () => setBody(''));
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <Textarea
        aria-label={label}
        placeholder="Escribe en Markdown…"
        rows={3}
        maxLength={50_000}
        value={body}
        onChange={(event) => setBody(event.target.value)}
      />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={pending || !body.trim()}>
          {submitLabel}
        </Button>
        {onCancel && <Button onClick={onCancel}>Cancelar</Button>}
      </div>
    </form>
  );
}

export function Comments({ taskKey, board }: { taskKey: string; board: string }) {
  const comments = useQuery({ ...commentsQuery(taskKey), refetchInterval: POLL_MS });
  const write = useApiMutation([keys.comments(taskKey), keys.activity(taskKey), keys.tasks(board)]);
  const [editing, setEditing] = useState<string | null>(null);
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
                label="Editar comentario"
                submitLabel="Guardar"
                initial={comment.body}
                pending={write.isPending}
                onCancel={() => setEditing(null)}
                onSubmit={(body) =>
                  write.mutate(
                    { path: `${path}/${comment.id}`, method: 'PATCH', body: { body } },
                    { onSuccess: () => setEditing(null) },
                  )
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
        label="Nuevo comentario"
        submitLabel="Comentar"
        pending={write.isPending}
        onSubmit={(body, done) =>
          write.mutate({ path, method: 'POST', body: { body } }, { onSuccess: done })
        }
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
