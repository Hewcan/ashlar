import { AsyncLocalStorage } from 'node:async_hooks';
import { createHttpHandler, type FetchLike } from '@ashlar/mcp';
import type { App } from '../app.ts';

/**
 * MCP over HTTP on the agents port. Tool calls go through the REST routes in-process, with
 * the caller's own API key, so validation and permissions are exactly the same.
 */
export async function mcpRoutes(app: App): Promise<void> {
  // `request.ip` already honours TRUST_PROXY, so the REST request takes it as its socket address.
  const callerIp = new AsyncLocalStorage<string>();
  const viaRest: FetchLike = async (url, init) => {
    const { pathname, search } = new URL(url);
    const response = await app.inject({
      method: init.method as 'GET',
      url: pathname + search,
      headers: init.headers as Record<string, string>,
      payload: init.body as string | undefined,
      remoteAddress: callerIp.getStore(),
    });
    return new Response(response.body, {
      status: response.statusCode,
      headers: { 'content-type': String(response.headers['content-type']) },
    });
  };
  const handler = createHttpHandler('http://ashlar.internal', viaRest);
  app.addHook('onClose', () => handler.close());

  app.route({
    method: ['GET', 'POST', 'DELETE'],
    url: '/mcp',
    schema: { hide: true },
    handler: async (request, reply) => {
      const headers = new Headers();
      for (const [name, value] of Object.entries(request.headers)) {
        if (value !== undefined && name !== 'content-length') headers.set(name, String(value));
      }
      // The auth hook also accepts X-API-Key; the MCP layer only knows bearer tokens.
      const key = request.headers['x-api-key'];
      if (!headers.has('authorization') && key)
        headers.set('authorization', `Bearer ${String(key)}`);
      const hasBody = request.method === 'POST';
      const body = hasBody ? JSON.stringify(request.body) : undefined;
      const web = new Request('http://ashlar.internal/mcp', {
        method: request.method,
        headers,
        body,
      });
      const response = await callerIp.run(request.ip, () => handler.fetch(web, request.body));
      reply.status(response.status);
      response.headers.forEach((value, name) => reply.header(name, value));
      return reply.send(await response.text());
    },
  });
}
