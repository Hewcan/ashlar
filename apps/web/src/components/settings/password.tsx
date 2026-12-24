import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage } from '../../lib/api.ts';
import { useApiMutation } from '../../lib/queries.ts';
import { sessionQuery } from '../../lib/session.ts';
import { Button, ErrorText, Field, Input } from '../ui.tsx';

export function Password() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const change = useApiMutation([]);
  const [mismatch, setMismatch] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const newPassword = data.get('newPassword');
    setMismatch(newPassword !== data.get('repeat'));
    if (newPassword !== data.get('repeat')) return;
    change.mutate(
      {
        path: '/auth/password',
        method: 'POST',
        body: { currentPassword: data.get('currentPassword'), newPassword },
      },
      {
        // The server closes every session, this one included.
        onSuccess: () => {
          queryClient.setQueryData(sessionQuery.queryKey, null);
          void navigate({ to: '/login' });
        },
      },
    );
  }

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-medium">Contraseña</h2>
      <form onSubmit={submit} className="max-w-sm space-y-3">
        <Field label="Contraseña actual">
          <Input name="currentPassword" type="password" autoComplete="current-password" required />
        </Field>
        <Field
          label="Contraseña nueva"
          hint="Mínimo 12 caracteres. Se cerrarán todas las sesiones."
        >
          <Input
            name="newPassword"
            type="password"
            autoComplete="new-password"
            minLength={12}
            required
          />
        </Field>
        <Field label="Repite la contraseña nueva">
          <Input name="repeat" type="password" autoComplete="new-password" required />
        </Field>
        <ErrorText>
          {mismatch ? 'Las contraseñas no coinciden.' : change.error && errorMessage(change.error)}
        </ErrorText>
        <Button type="submit" disabled={change.isPending}>
          Cambiar contraseña
        </Button>
      </form>
    </section>
  );
}
