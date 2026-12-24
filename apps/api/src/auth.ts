import type { App, AppDeps } from './app.ts';
import { AppError, forbidden, unauthorized } from './lib/errors.ts';
import type { Principal } from './lib/access.ts';
import { authenticateKey } from './services/api-keys.ts';
import { findSession } from './services/auth.ts';

export const SESSION_COOKIE = 'ashlar_session';

declare module 'fastify' {
  interface FastifyRequest {
    principal: Principal | null;
  }
  interface FastifyContextConfig {
    public?: boolean;
    /** Records the request in the audit log under this name. */
    audit?: string;
  }
}

const API_KEY = /^Bearer (\S+)$/i;
const REQUESTS_PER_KEY = 300;

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function registerSessionAuth(app: App, { db, config }: AppDeps): void {
  const allowedOrigin = new URL(config.PUBLIC_URL).origin;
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

export function registerKeyAuth(app: App, { db }: AppDeps): void {
  const limiter = app.createRateLimit({
    max: REQUESTS_PER_KEY,
    timeWindow: '1 minute',
    keyGenerator: (request) => request.principal?.apiKeyId ?? request.ip,
  });
  app.addHook('onRequest', async (request) => {
    if (request.url.startsWith('/health/')) return;
    const header = request.headers['x-api-key'];
    const token =
      API_KEY.exec(request.headers.authorization ?? '')?.[1] ??
      (typeof header === 'string' ? header : undefined);
    const principal = token ? await authenticateKey(db, token, request.ip) : undefined;
    if (!principal) throw unauthorized();
    request.principal = principal;
    // MCP calls end up as REST requests, which are the ones that count.
    if (request.url.startsWith('/mcp')) return;
    const limit = await limiter(request);
    if (!limit.isAllowed && limit.isExceeded) {
      throw new AppError(429, 'rate_limited', `Limit: ${REQUESTS_PER_KEY} requests per minute`);
    }
  });
}
