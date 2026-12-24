import swagger from '@fastify/swagger';
import scalar from '@scalar/fastify-api-reference';
import { problemSchema } from '@ashlar/shared';
import { jsonSchemaTransform, jsonSchemaTransformObject } from 'fastify-type-provider-zod';
import type { App, AppDeps, Surface } from './app.ts';
import { SESSION_COOKIE } from './auth.ts';
import { findSession } from './services/auth.ts';

export async function registerOpenApi(app: App, surface: Surface): Promise<void> {
  // Every documented route can answer with a problem.
  app.addHook('onRoute', (route) => {
    const schema = route.schema as
      { hide?: boolean; response?: Record<string, unknown> } | undefined;
    if (schema?.response && !schema.hide) {
      schema.response = { ...schema.response, default: problemSchema };
    }
  });
  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'Ashlar API',
        version: '1.0.0',
        description:
          'Task manager for one person and their AI agents. Agents and n8n use the agents port ' +
          'with `Authorization: Bearer ash_…`. The web port only accepts the browser session.',
      },
      components: {
        securitySchemes: {
          apiKey: { type: 'http', scheme: 'bearer' },
          session: { type: 'apiKey', in: 'cookie', name: SESSION_COOKIE },
        },
      },
      security: surface === 'web' ? [{ session: [] }] : [{ apiKey: [] }],
    },
    transform: jsonSchemaTransform,
    transformObject: jsonSchemaTransformObject,
  });
}

/** Interactive documentation, only with an open session. */
export async function registerDocs(app: App, { db }: AppDeps): Promise<void> {
  await app.register(async (docs) => {
    docs.addHook('onRequest', async (request, reply) => {
      const token = request.cookies[SESSION_COOKIE];
      if (!token || !(await findSession(db, token))) return reply.redirect('/login');
      // The viewer boots from an inline script, so this page needs a looser policy.
      reply.header(
        'content-security-policy',
        "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; " +
          "img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
      );
    });
    docs.get('/openapi.json', { schema: { hide: true } }, () => app.swagger());
    await docs.register(scalar, {
      routePrefix: '/docs',
      configuration: {
        url: '/openapi.json',
        withDefaultFonts: false,
        telemetry: false,
        showDeveloperTools: 'never',
        agent: { disabled: true },
      },
    });
  });
}
