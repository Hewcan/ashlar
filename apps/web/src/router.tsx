import { QueryClient } from '@tanstack/react-query';
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  redirect,
} from '@tanstack/react-router';
import { Shell } from './components/shell.tsx';
import { ApiError } from './lib/api.ts';
import { sessionQuery } from './lib/session.ts';
import { BoardSettingsPage } from './pages/board-settings.tsx';
import { BoardPage } from './pages/board.tsx';
import { HomePage } from './pages/home.tsx';
import { LoginPage } from './pages/login.tsx';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5_000,
      retry: (count, error) =>
        count < 2 &&
        !(error instanceof ApiError && error.problem.status >= 400 && error.problem.status < 500),
    },
  },
});

const root = createRootRouteWithContext<{ queryClient: QueryClient }>()();

const login = createRoute({ getParentRoute: () => root, path: '/login', component: LoginPage });

const shell = createRoute({
  getParentRoute: () => root,
  id: 'shell',
  component: Shell,
  // `?task=WEB-12` opens the task over whatever view is below.
  validateSearch: (search: Record<string, unknown>): { task?: string } =>
    typeof search.task === 'string' ? { task: search.task } : {},
  beforeLoad: async ({ context }) => {
    if (!(await context.queryClient.ensureQueryData(sessionQuery)))
      throw redirect({ to: '/login' });
  },
});

const home = createRoute({
  getParentRoute: () => shell,
  path: '/',
  component: HomePage,
});

const board = createRoute({
  getParentRoute: () => shell,
  path: '/b/$key',
  component: BoardPage,
});

const boardSettings = createRoute({
  getParentRoute: () => shell,
  path: '/b/$key/ajustes',
  component: BoardSettingsPage,
});

export const router = createRouter({
  routeTree: root.addChildren([login, shell.addChildren([home, board, boardSettings])]),
  context: { queryClient },
  defaultPreload: 'intent',
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
