import { useQueryClient } from '@tanstack/react-query';
import { Link, Outlet, useNavigate } from '@tanstack/react-router';
import { LogOut, Moon, Sun } from 'lucide-react';
import { api } from '../lib/api.ts';
import { sessionQuery } from '../lib/session.ts';
import { setTheme, useTheme } from '../lib/theme.ts';
import { Button, Logo } from './ui.tsx';

export function Shell() {
  const theme = useTheme();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  async function logout() {
    await api('/auth/logout', 'POST');
    queryClient.clear();
    queryClient.setQueryData(sessionQuery.queryKey, null);
    await navigate({ to: '/login' });
  }

  const other = theme === 'dark' ? 'claro' : 'oscuro';
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center gap-2 border-b border-border bg-surface px-4 py-2">
        <Link to="/" aria-label="Inicio" className="mr-auto">
          <Logo />
        </Link>
        <Button
          variant="ghost"
          aria-label={`Cambiar a modo ${other}`}
          title={`Modo ${other}`}
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        >
          {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        </Button>
        <Button variant="ghost" onClick={() => void logout()}>
          <LogOut size={18} /> <span className="hidden sm:inline">Salir</span>
        </Button>
      </header>
      <Outlet />
    </div>
  );
}
