import { lookup } from 'node:dns';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import type { Config } from '../config.ts';

const TIMEOUT_MS = 10_000;
const MAX_RESPONSE_CHARS = 2_000;

/** `host:port` pairs that webhooks may call. */
export function allowedHosts(config: Pick<Config, 'WEBHOOK_ALLOWED_HOSTS' | 'N8N_URL'>): string[] {
  const hosts = config.WEBHOOK_ALLOWED_HOSTS.map((host) => host.toLowerCase());
  if (config.N8N_URL) hosts.unshift(hostPort(new URL(config.N8N_URL)));
  return [...new Set(hosts)];
}

function hostPort(url: URL): string {
  return `${url.hostname}:${url.port || (url.protocol === 'https:' ? '443' : '80')}`;
}

/** An entry without port allows the default ones, 80 and 443. */
export function isAllowed(target: string, allowed: string[]): boolean {
  const url = new URL(target);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return false;
  return allowed.includes(hostPort(url)) || (!url.port && allowed.includes(url.hostname));
}

// Never legitimate targets, even if an allowed name resolves to them: cloud metadata and such.
const blocked = new BlockList();
blocked.addSubnet('169.254.0.0', 16, 'ipv4');
blocked.addSubnet('0.0.0.0', 8, 'ipv4');
blocked.addSubnet('224.0.0.0', 4, 'ipv4');
blocked.addSubnet('fe80::', 10, 'ipv6');
blocked.addSubnet('ff00::', 8, 'ipv6');
blocked.addAddress('::', 'ipv6');
const isBlocked = (address: string) =>
  blocked.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4');

// Runs as part of the connection, so the address that is checked is the one that is used.
const safeLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, '', 0);
    const safe = addresses.filter(({ address }) => !isBlocked(address));
    const [first] = safe;
    if (!first) return callback(new Error(`${hostname} resolves to a blocked address`), '', 0);
    if (options.all) return callback(null, safe);
    return callback(null, first.address, first.family);
  });
};

export interface OutboundResult {
  status: number | null;
  body: string | null;
  error: string | null;
  durationMs: number;
}

/** POST without following redirects. It never throws: failures are part of the result. */
export function post(
  target: string,
  body: string,
  headers: Record<string, string>,
): Promise<OutboundResult> {
  const url = new URL(target);
  const started = performance.now();
  return new Promise((resolve) => {
    const finish = (result: Omit<OutboundResult, 'durationMs'>) =>
      resolve({ ...result, durationMs: Math.round(performance.now() - started) });
    const fail = (error: string) => finish({ status: null, body: null, error });
    if (
      isIP(url.hostname.replace(/^\[|\]$/g, '')) &&
      isBlocked(url.hostname.replace(/^\[|\]$/g, ''))
    ) {
      return fail('Blocked address');
    }
    const send = url.protocol === 'https:' ? httpsRequest : httpRequest;
    const request = send(
      url,
      {
        method: 'POST',
        headers: { ...headers, 'content-length': Buffer.byteLength(body) },
        lookup: safeLookup,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
      (response) => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => {
          if (text.length < MAX_RESPONSE_CHARS) text += chunk;
        });
        response.on('error', (error) => fail(error.message));
        response.on('end', () => {
          const status = response.statusCode ?? 0;
          const ok = status >= 200 && status < 300;
          finish({
            status,
            // PostgreSQL text cannot hold NUL characters.
            body: text.slice(0, MAX_RESPONSE_CHARS).replaceAll('\0', ''),
            error: ok
              ? null
              : status >= 300 && status < 400
                ? 'Redirects are not followed'
                : `HTTP ${status}`,
          });
        });
      },
    );
    request.on('error', (error) =>
      fail(
        error.name === 'TimeoutError' || error.name === 'AbortError' ? 'Timed out' : error.message,
      ),
    );
    request.end(body);
  });
}
