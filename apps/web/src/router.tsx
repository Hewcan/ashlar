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
  beforeLoad: async ({ context }) => {
    if (!(await context.queryClient.ensureQueryData(sessionQuery)))
      throw redirect({ to: '/login' });
  },
});

const home = createRoute({
  getParentRoute: () => shell,
  path: '/',
  component: () => <main className="p-6 text-muted">Todavía no hay tableros.</main>,
});

export const router = createRouter({
  routeTree: root.addChildren([login, shell.addChildren([home])]),
  context: { queryClient },
  defaultPreload: 'intent',
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
