import type { Session } from '@ashlar/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearch } from '@tanstack/react-router';
import type { FormEvent } from 'react';
import { Button, ErrorText, Field, Input, Logo } from '../components/ui.tsx';
import { api, errorMessage } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { applyLanguage, sessionQuery } from '../lib/session.ts';

export function LoginPage() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const { next } = useSearch({ from: '/login' });
  const login = useMutation({
    mutationFn: (body: { username: string; password: string }) =>
      api<Session>('/auth/login', 'POST', body),
    onSuccess: async (session) => {
      queryClient.setQueryData(sessionQuery.queryKey, session);
      await applyLanguage(session);
      router.history.push(next ?? '/');
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    login.mutate({
      username: String(data.get('username')),
      password: String(data.get('password')),
    });
  }

  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <form
        onSubmit={submit}
        className="w-full max-w-sm space-y-5 rounded-2xl border border-border bg-surface p-6 sm:p-8"
      >
        <h1>
          <Logo />
        </h1>
        <Field label={t.login.username}>
          <Input name="username" autoComplete="username" required />
        </Field>
        <Field label={t.login.password}>
          <Input name="password" type="password" autoComplete="current-password" required />
        </Field>
        <ErrorText>{login.error && errorMessage(login.error)}</ErrorText>
        <Button type="submit" variant="primary" className="w-full" disabled={login.isPending}>
          {login.isPending ? t.login.submitting : t.login.submit}
        </Button>
      </form>
    </main>
  );
}
