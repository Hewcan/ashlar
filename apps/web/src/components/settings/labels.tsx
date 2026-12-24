import type { Board, Label } from '@ashlar/shared';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage } from '../../lib/api.ts';
import { keys, useApiMutation } from '../../lib/queries.ts';
import { Button, ConfirmDialog, ErrorText, Input } from '../ui.tsx';

const colorClass = 'size-9 shrink-0 cursor-pointer rounded-lg border border-border bg-bg';

export function LabelSettings({ board }: { board: Board }) {
  const write = useApiMutation([keys.board(board.key), keys.tasks(board.key)]);
  const [deleting, setDeleting] = useState<Label | null>(null);
  const path = `/boards/${board.key}/labels`;
  const patch = (label: Label, body: Partial<Label>) =>
    write.mutate({ path: `${path}/${label.id}`, method: 'PATCH', body });

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    write.mutate({ path, method: 'POST', body }, { onSuccess: () => form.reset() });
  }

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-medium">Etiquetas</h2>
      <ul className="space-y-2">
        {board.labels.map((label) => (
          <li key={label.id} className="flex items-center gap-2">
            <input
              key={label.color}
              type="color"
              aria-label={`Color de ${label.name}`}
              className={colorClass}
              defaultValue={label.color}
              onBlur={(event) => {
                if (event.target.value !== label.color.toLowerCase()) {
                  patch(label, { color: event.target.value });
                }
              }}
            />
            <Input
              key={label.name}
              aria-label={`Nombre de ${label.name}`}
              maxLength={40}
              defaultValue={label.name}
              onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
              onBlur={(event) => {
                const name = event.target.value.trim();
                if (!name) event.target.value = label.name;
                else if (name !== label.name) patch(label, { name });
              }}
            />
            <Button
              variant="ghost"
              aria-label={`Borrar ${label.name}`}
              onClick={() => setDeleting(label)}
            >
              <Trash2 size={16} aria-hidden />
            </Button>
          </li>
        ))}
      </ul>
      <form onSubmit={create} className="flex gap-2">
        <input
          type="color"
          name="color"
          defaultValue="#8a8378"
          aria-label="Color de la nueva etiqueta"
          className={colorClass}
        />
        <Input
          name="name"
          required
          maxLength={40}
          placeholder="Nueva etiqueta"
          aria-label="Nombre de la nueva etiqueta"
        />
        <Button type="submit">Añadir</Button>
      </form>
      <ErrorText>{write.error && errorMessage(write.error)}</ErrorText>
      {deleting && (
        <ConfirmDialog
          title={`Borrar la etiqueta «${deleting.name}»`}
          confirmLabel="Borrar"
          onClose={() => setDeleting(null)}
          onConfirm={() => {
            write.mutate({ path: `${path}/${deleting.id}`, method: 'DELETE' });
            setDeleting(null);
          }}
        >
          <p>Se quitará de todas las tareas del tablero.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
