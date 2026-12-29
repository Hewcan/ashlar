import { useQueryClient } from '@tanstack/react-query';
import { Link, Outlet, useNavigate, useSearch } from '@tanstack/react-router';
import { LogOut, Menu, Moon, Sun } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { api } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { sessionQuery } from '../lib/session.ts';
import { setTheme, useTheme } from '../lib/theme.ts';
import { NewBoardDialog } from './new-board-dialog.tsx';
import { Sidebar } from './sidebar.tsx';
import { Button, Dialog, Logo } from './ui.tsx';

// Loaded on demand: it brings the Markdown renderer with it.
const TaskDialog = lazy(() =>
  import('./task/task-dialog.tsx').then((module) => ({ default: module.TaskDialog })),
);

export function Shell() {
  const theme = useTheme();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { task } = useSearch({ strict: false });
  const [drawer, setDrawer] = useState(false);
  const [creating, setCreating] = useState(false);

  async function logout() {
    // Notifications show task titles: a device without session must not receive them.
    // Loaded on demand, and never an obstacle to leaving.
    await import('../lib/push.ts').then(({ leaveDevice }) => leaveDevice()).catch(() => {});
    await api('/auth/logout', 'POST');
    queryClient.clear();
    queryClient.setQueryData(sessionQuery.queryKey, null);
    await navigate({ to: '/login' });
  }

  const switchTheme = theme === 'dark' ? t.shell.lightMode : t.shell.darkMode;
  return (
    // Pages marked with data-fit-screen take the height of the screen and scroll inside.
    <div className="flex min-h-dvh flex-col has-data-fit-screen:h-dvh">
      <header className="flex items-center gap-2 border-b border-border bg-surface px-4 py-2">
        <Button
          variant="ghost"
          className="md:hidden"
          aria-label={t.shell.openMenu}
          onClick={() => setDrawer(true)}
        >
          <Menu size={18} />
        </Button>
        <Link to="/" aria-label={t.shell.home} className="mr-auto">
          <Logo />
        </Link>
        <Button
          variant="ghost"
          aria-label={switchTheme}
          title={switchTheme}
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        >
          {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        </Button>
        <Button variant="ghost" onClick={() => void logout()}>
          <LogOut size={18} /> <span className="hidden sm:inline">{t.shell.logOut}</span>
        </Button>
      </header>
      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-56 shrink-0 overflow-y-auto border-r border-border p-3 md:block">
          <Sidebar onNewBoard={() => setCreating(true)} />
        </aside>
        <div className="min-w-0 flex-1">
          <Outlet />
        </div>
      </div>
      {drawer && (
        <Dialog
          title={t.shell.menu}
          onClose={() => setDrawer(false)}
          className="!m-0 !h-dvh !max-h-dvh w-72 !rounded-none"
        >
          <Sidebar
            onNavigate={() => setDrawer(false)}
            onNewBoard={() => {
              setDrawer(false);
              setCreating(true);
            }}
          />
        </Dialog>
      )}
      {creating && <NewBoardDialog onClose={() => setCreating(false)} />}
      {task && (
        <Suspense fallback={null}>
          <TaskDialog key={task} taskKey={task} />
        </Suspense>
      )}
    </div>
  );
}
