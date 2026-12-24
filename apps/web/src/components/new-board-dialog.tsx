import type { Board, BoardCreate } from '@ashlar/shared';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage } from '../lib/api.ts';
import { suggestKey } from '../lib/order.ts';
import { keys, useApiMutation } from '../lib/queries.ts';
import { BoardFields, readBoardFields } from './board-fields.tsx';
import { Button, Dialog, ErrorText, Field, Input } from './ui.tsx';

export function NewBoardDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const create = useApiMutation<Board>([keys.boards]);
  const [name, setName] = useState('');
  const [customKey, setCustomKey] = useState<string | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body: BoardCreate = {
      ...readBoardFields(new FormData(event.currentTarget)),
      key: customKey ?? suggestKey(name),
    };
    create.mutate(
      { path: '/boards', method: 'POST', body },
      {
        onSuccess: (board) => {
          onClose();
          void navigate({ to: '/b/$key', params: { key: board.key } });
        },
      },
    );
  }

  return (
    <Dialog title="Nuevo tablero" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nombre">
          <Input
            name="name"
            required
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <Field label="Clave" hint="De 2 a 10 letras o cifras. No se puede cambiar después.">
          <Input
            required
            pattern="[A-Z][A-Z0-9]{1,9}"
            maxLength={10}
            value={customKey ?? suggestKey(name)}
            onChange={(event) => setCustomKey(event.target.value.toUpperCase())}
          />
        </Field>
        <BoardFields />
        <ErrorText>{create.error && errorMessage(create.error)}</ErrorText>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant="primary" disabled={create.isPending}>
            Crear tablero
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
