import { createServer } from 'node:http';
import { parseArgs } from 'node:util';
import {
  hostHeaderValidationResponse,
  originValidationResponse,
} from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { AshlarClient } from './client.ts';
import { createHttpHandler } from './http.ts';
import { buildServer } from './server.ts';

const HELP = `Usage: ashlar-mcp [--http] [--port 3333] [--host 127.0.0.1]

Environment:
  ASHLAR_URL      Address of the agents port, such as https://api.homelab.internal:8443
  ASHLAR_API_KEY  API key (stdio only; over HTTP each client sends its own)
  ASHLAR_ALLOWED_HOSTS  Extra host names accepted over HTTP, comma separated`;

const { values } = parseArgs({
  options: {
    http: { type: 'boolean', default: false },
    port: { type: 'string', default: '3333' },
    host: { type: 'string', default: '127.0.0.1' },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

// stdout belongs to the protocol in stdio mode, so messages for people go to stderr.
function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const url = process.env.ASHLAR_URL;
if (values.help) {
  console.error(HELP);
} else if (!url) {
  fail(`ASHLAR_URL is required\n\n${HELP}`);
} else if (values.http) {
  listen(url, values.host, Number(values.port));
} else {
  const apiKey = process.env.ASHLAR_API_KEY;
  if (!apiKey) fail(`ASHLAR_API_KEY is required\n\n${HELP}`);
  serveStdio(() => buildServer(new AshlarClient(url, apiKey)));
}

function listen(baseUrl: string, host: string, port: number): void {
  const handler = createHttpHandler(baseUrl);
  const extra = (process.env.ASHLAR_ALLOWED_HOSTS ?? '').split(',').filter(Boolean);
  const allowed = ['localhost', '127.0.0.1', '[::1]', host, ...extra];
  const server = createServer((incoming, outgoing) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of incoming) chunks.push(chunk as Buffer);
      const headers = new Headers();
      for (const [name, value] of Object.entries(incoming.headers)) {
        if (value !== undefined) headers.set(name, String(value));
      }
      const request = new Request(`http://${incoming.headers.host ?? 'localhost'}${incoming.url}`, {
        method: incoming.method,
        headers,
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      });
      // Stops web pages from reaching a local server through DNS rebinding.
      const response =
        hostHeaderValidationResponse(request, allowed) ??
        originValidationResponse(request, allowed) ??
        (new URL(request.url).pathname === '/mcp'
          ? await handler.fetch(request)
          : new Response('Not found', { status: 404 }));
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    })().catch((error: unknown) => {
      console.error(error);
      if (!outgoing.headersSent) outgoing.writeHead(500);
      outgoing.end();
    });
  });
  server.listen(port, host, () => console.error(`Ashlar MCP on http://${host}:${port}/mcp`));
}
