import { createMcpHandler } from '@modelcontextprotocol/server';
import { AshlarClient, type FetchLike } from './client.ts';
import { buildServer } from './server.ts';

const bearer = (request?: Request) =>
  /^Bearer (\S+)$/i.exec(request?.headers.get('authorization') ?? '')?.[1];

/**
 * Stateless Streamable HTTP handler. Every request brings its own API key, which is
 * forwarded to the REST API: this layer never decides permissions.
 */
export function createHttpHandler(baseUrl: string, fetchImpl?: FetchLike) {
  const handler = createMcpHandler(
    ({ requestInfo }) =>
      buildServer(new AshlarClient(baseUrl, bearer(requestInfo) ?? '', fetchImpl)),
    { responseMode: 'json' },
  );
  return {
    close: () => handler.close(),
    async fetch(request: Request, parsedBody?: unknown): Promise<Response> {
      if (!bearer(request)) {
        return Response.json(
          { error: 'Send your API key as "Authorization: Bearer ash_…"' },
          { status: 401, headers: { 'www-authenticate': 'Bearer' } },
        );
      }
      return handler.fetch(request, { parsedBody });
    },
  };
}
