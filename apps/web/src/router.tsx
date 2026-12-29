import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
  redirect,
} from '@tanstack/react-router';
import { Shell } from './components/shell.tsx';
import { ApiError } from './lib/api.ts';
import { sessionQuery } from './lib/session.ts';
import { parseBoardSearch, parseListSearch } from './lib/list.ts';
import { ErrorPage, NotFoundPage } from './pages/error.tsx';
import { LoginPage } from './pages/login.tsx';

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
  component: lazyRouteComponent(() => import('./pages/home.tsx'), 'HomePage'),
});

const board = createRoute({
  getParentRoute: () => shell,
  path: '/b/$key',
  component: lazyRouteComponent(() => import('./pages/board.tsx'), 'BoardPage'),
  validateSearch: parseBoardSearch,
});

const boardSettings = createRoute({
  getParentRoute: () => shell,
  path: '/b/$key/ajustes',
  component: lazyRouteComponent(() => import('./pages/board-settings.tsx'), 'BoardSettingsPage'),
});

const webhooks = createRoute({
  getParentRoute: () => shell,
  path: '/b/$key/webhooks',
  component: lazyRouteComponent(() => import('./pages/webhooks.tsx'), 'WebhooksPage'),
});

const branches = createRoute({
  getParentRoute: () => shell,
  path: '/b/$key/ramas',
  component: lazyRouteComponent(() => import('./pages/branches.tsx'), 'BranchesPage'),
});

const list = createRoute({
  getParentRoute: () => shell,
  path: '/b/$key/lista',
  component: lazyRouteComponent(() => import('./pages/list.tsx'), 'ListPage'),
  // Filters and order live in the URL so that a view can be shared.
  validateSearch: parseListSearch,
});

const backlog = createRoute({
  getParentRoute: () => shell,
  path: '/b/$key/backlog',
  component: lazyRouteComponent(() => import('./pages/backlog.tsx'), 'BacklogPage'),
});

const sprint = createRoute({
  getParentRoute: () => shell,
  path: '/b/$key/sprint',
  component: lazyRouteComponent(() => import('./pages/sprint.tsx'), 'SprintPage'),
});

const settings = createRoute({
  getParentRoute: () => shell,
  path: '/ajustes',
  component: lazyRouteComponent(() => import('./pages/settings.tsx'), 'SettingsPage'),
});

const search = createRoute({
  getParentRoute: () => shell,
  path: '/buscar',
  component: lazyRouteComponent(() => import('./pages/search.tsx'), 'SearchPage'),
  validateSearch: (raw: Record<string, unknown>): { q?: string } => {
    const { q } = parseListSearch(raw);
    return q ? { q } : {};
  },
});

const inbox = createRoute({
  getParentRoute: () => shell,
  path: '/pendientes',
  component: lazyRouteComponent(() => import('./pages/inbox.tsx'), 'InboxPage'),
});

export const router = createRouter({
  routeTree: root.addChildren([
    login,
    shell.addChildren([
      home,
      search,
      inbox,
      settings,
      board,
      list,
      backlog,
      sprint,
      boardSettings,
      webhooks,
      branches,
    ]),
  ]),
  context: { queryClient },
  defaultPreload: 'intent',
  defaultErrorComponent: ErrorPage,
  defaultNotFoundComponent: NotFoundPage,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
