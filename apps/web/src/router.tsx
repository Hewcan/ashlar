import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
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
import { SettingsPage } from './pages/settings.tsx';
import { WebhooksPage } from './pages/webhooks.tsx';

/** The session can end at any time: go back to the login page and remember where we were. */
function onError(error: unknown) {
  if (!(error instanceof ApiError) || error.problem.code !== 'unauthorized') return;
  if (router.state.location.pathname === '/login') return;
  queryClient.setQueryData(sessionQuery.queryKey, null);
  void router.navigate({ to: '/login', search: { next: router.state.location.href } });
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError }),
  mutationCache: new MutationCache({ onError }),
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

const login = createRoute({
  getParentRoute: () => root,
  path: '/login',
  component: LoginPage,
  // Only local paths: `//host` would leave the site.
  validateSearch: (search: Record<string, unknown>): { next?: string } =>
    typeof search.next === 'string' && /^\/(?![/\\])/.test(search.next)
      ? { next: search.next }
      : {},
});

const shell = createRoute({
  getParentRoute: () => root,
  id: 'shell',
  component: Shell,
  // `?task=WEB-12` opens the task over whatever view is below.
  validateSearch: (search: Record<string, unknown>): { task?: string } =>
    typeof search.task === 'string' ? { task: search.task } : {},
  beforeLoad: async ({ context, location }) => {
    if (!(await context.queryClient.ensureQueryData(sessionQuery)))
      throw redirect({ to: '/login', search: { next: location.href } });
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

const webhooks = createRoute({
  getParentRoute: () => shell,
  path: '/b/$key/webhooks',
  component: WebhooksPage,
});

const settings = createRoute({
  getParentRoute: () => shell,
  path: '/ajustes',
  component: SettingsPage,
});

export const router = createRouter({
  routeTree: root.addChildren([
    login,
    shell.addChildren([home, settings, board, boardSettings, webhooks]),
  ]),
  context: { queryClient },
  defaultPreload: 'intent',
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
