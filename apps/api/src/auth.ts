import type { App, AppDeps } from './app.ts';
import { forbidden, unauthorized } from './lib/errors.ts';
import type { Principal } from './lib/access.ts';
import { findSession } from './services/auth.ts';

export const SESSION_COOKIE = 'ashlar_session';

declare module 'fastify' {
  interface FastifyRequest {
    principal: Principal | null;
  }
  interface FastifyContextConfig {
    public?: boolean;
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function registerSessionAuth(app: App, { db, config }: AppDeps): void {
  const allowedOrigin = new URL(config.PUBLIC_URL).origin;
  app.decorateRequest('principal', null);
  app.addHook('onRequest', async (request) => {
    if (!request.url.startsWith('/api/')) return;
    // CSRF defence on top of SameSite=Lax cookies.
    const { origin } = request.headers;
    if (!SAFE_METHODS.has(request.method) && origin && origin !== allowedOrigin) {
      throw forbidden('Origin not allowed: check PUBLIC_URL');
    }
    if (request.routeOptions.config.public) return;
    const token = request.cookies[SESSION_COOKIE];
    const session = token ? await findSession(db, token) : undefined;
    if (!session) throw unauthorized();
    request.principal = {
      actor: { type: 'user', name: session.username },
      allBoards: 'admin',
      boards: new Map(),
    };
  });
}
