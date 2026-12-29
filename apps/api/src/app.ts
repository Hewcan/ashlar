import { existsSync } from 'node:fs';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { STATUS_CODES } from 'node:http';
import Fastify, {
  type FastifyBaseLogger,
  type FastifyInstance,
  type RawServerDefault,
} from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  isResponseSerializationError,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Problem } from '@ashlar/shared';
import { cleanupRoutes } from './routes/cleanup.ts';
import { pushRoutes } from './routes/push.ts';
import { sprintRoutes } from './routes/sprints.ts';
import { webhookRoutes } from './routes/webhooks.ts';
import type { Config } from './config.ts';
import type { Db } from './db/client.ts';
import { AppError } from './lib/errors.ts';
import { configureLinks } from './services/events.ts';
import { registerAudit } from './audit.ts';
import { registerKeyAuth, registerSessionAuth } from './auth.ts';
import { registerDocs, registerOpenApi } from './openapi.ts';
import { apiKeyRoutes } from './routes/api-keys.ts';
import { authRoutes } from './routes/auth.ts';
import { boardRoutes } from './routes/boards.ts';
import { healthRoutes } from './routes/health.ts';
import { identityRoutes } from './routes/identity.ts';
import { mcpRoutes } from './routes/mcp.ts';
import { taskRoutes } from './routes/tasks.ts';

export type App = FastifyInstance<
  RawServerDefault,
  IncomingMessage,
  ServerResponse,
  FastifyBaseLogger,
  ZodTypeProvider
>;

export interface AppDeps {
  db: Db;
  config: Config;
}

/** `web`: interface, login and cookie sessions. `agents`: API keys only, no interface. */
export type Surface = 'web' | 'agents';

export async function buildApp(deps: AppDeps, surface: Surface): Promise<App> {
  const { config } = deps;
  configureLinks(config.PUBLIC_URL, config.INTERNAL_API_URL);
  const app = Fastify({
    logger:
      config.NODE_ENV === 'test'
        ? false
        : { level: config.LOG_LEVEL, redact: ['req.headers.authorization', 'req.headers.cookie'] },
    trustProxy: config.TRUST_PROXY.length > 0 ? config.TRUST_PROXY : false,
    bodyLimit: 1024 * 1024,
  }).withTypeProvider<ZodTypeProvider>() as unknown as App;

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  registerErrorHandling(app);

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'https:'],
        fontSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: null,
      },
    },
    // TLS ends at the proxy, which owns HSTS.
    strictTransportSecurity: false,
  });
  await app.register(rateLimit, {
    max: config.RATE_LIMIT_MAX,
    timeWindow: '1 minute',
    allowList: (request) => request.url.startsWith('/health/'),
  });

  app.decorateRequest('principal', null);
  await registerOpenApi(app, surface);
  registerAudit(app, deps);

  await app.register(healthRoutes, deps);
  if (surface === 'web') {
    await app.register(cookie);
    registerSessionAuth(app, deps);
    await app.register(
      async (api) => {
        await api.register(authRoutes, deps);
        await api.register(apiKeyRoutes, deps);
        await api.register(pushRoutes, deps);
        await api.register(coreRoutes, deps);
      },
      { prefix: '/api/v1' },
    );
    await registerDocs(app, deps);
    await registerWeb(app, config);
  } else {
    registerKeyAuth(app, deps);
    await app.register((api) => coreRoutes(api, deps), { prefix: '/api/v1' });
    await app.register(mcpRoutes);
    app.get('/openapi.json', { schema: { hide: true } }, () => app.swagger());
  }
  return app;
}

/** Routes shared by the web interface and API keys. */
async function coreRoutes(app: App, deps: AppDeps): Promise<void> {
  await app.register(identityRoutes, deps);
  await app.register(boardRoutes, deps);
  await app.register(taskRoutes, deps);
  await app.register(sprintRoutes, deps);
  await app.register(cleanupRoutes, deps);
  await app.register(webhookRoutes, deps);
}

function registerErrorHandling(app: App): void {
  const problem = (status: number, code: string, extra: Partial<Problem> = {}): Problem => ({
    type: 'about:blank',
    title: STATUS_CODES[status] ?? 'Error',
    status,
    code,
    ...extra,
  });

  app.setErrorHandler((error: Error & { statusCode?: number; code?: string }, request, reply) => {
    let body: Problem;
    if (error instanceof AppError) {
      body = problem(error.status, error.code, { detail: error.message, ...error.extra });
    } else if (hasZodFastifySchemaValidationErrors(error)) {
      body = problem(400, 'validation_error', {
        detail: 'The request is not valid',
        errors: error.validation.map((issue) => ({
          path: issue.instancePath.replace(/^\//, '').replaceAll('/', '.'),
          message: issue.message ?? 'Invalid value',
        })),
      });
    } else if (error.statusCode && error.statusCode < 500 && !isResponseSerializationError(error)) {
      const code =
        error.statusCode === 429 ? 'rate_limited' : (error.code ?? 'bad_request').toLowerCase();
      body = problem(error.statusCode, code, { detail: error.message });
    } else {
      request.log.error({ err: error }, 'Unhandled error');
      body = problem(500, 'internal_error');
    }
    return reply.status(body.status).type('application/problem+json').send(JSON.stringify(body));
  });

  app.setNotFoundHandler((_request, reply) =>
    reply
      .status(404)
      .type('application/problem+json')
      .send(JSON.stringify(problem(404, 'not_found'))),
  );
}

async function registerWeb(app: App, config: Config): Promise<void> {
  const root = config.WEB_DIST;
  if (!root || !existsSync(root)) return;
  await app.register(async (web) => {
    await web.register(fastifyStatic, {
      root,
      wildcard: false,
      setHeaders: (reply, path) => {
        const immutable = /[\\/]assets[\\/]/.test(path);
        reply.header(
          'cache-control',
          immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
        );
      },
    });
    // Client-side routes fall back to index.html; unknown API paths stay a JSON 404.
    web.get('/*', { schema: { hide: true } }, (request, reply) => {
      if (/^\/(api|health|docs|mcp|assets|openapi\.json)(\/|$)/.test(request.url))
        return reply.callNotFound();
      return reply.sendFile('index.html');
    });
  });
}
