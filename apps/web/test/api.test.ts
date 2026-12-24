import { afterEach, expect, it, vi } from 'vitest';
import { api, errorMessage } from '../src/lib/api.ts';

afterEach(() => vi.unstubAllGlobals());

it('translates API problems', async () => {
  const body = {
    type: 'about:blank',
    title: 'Unauthorized',
    status: 401,
    code: 'invalid_credentials',
  };
  vi.stubGlobal('fetch', async () => Response.json(body, { status: 401 }));
  const error = await api('/auth/login', 'POST', {}).catch((e: unknown) => e);
  expect(errorMessage(error)).toBe('Usuario o contraseña incorrectos.');
});

it('treats an HTML answer from the proxy as a connection problem', async () => {
  vi.stubGlobal('fetch', async () => new Response('<html></html>'));
  const error = await api('/boards').catch((e: unknown) => e);
  expect(errorMessage(error)).toBe('No hay conexión con el servidor.');
});
