import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { client, PASSWORD, setupApp } from './helpers.ts';

const ctx = await setupApp();

describe('authentication', () => {
  it('rejects anonymous requests and accepts a session', async () => {
    expect((await ctx.anonymous.get('/auth/session')).status).toBe(401);
    expect((await ctx.admin.get('/auth/session')).body).toEqual({
      username: 'admin',
      language: 'en',
    });
  });

  it('remembers the language in every session', async () => {
    expect((await ctx.anonymous.put('/auth/language', { language: 'fr' })).status).toBe(401);
    expect((await ctx.admin.put('/auth/language', { language: 'xx' })).status).toBe(400);
    expect((await ctx.admin.put('/auth/language', { language: 'fr' })).status).toBe(200);
    expect((await ctx.admin.get('/auth/session')).body.language).toBe('fr');
    const credentials = { username: 'admin', password: PASSWORD };
    expect((await ctx.anonymous.post('/auth/login', credentials)).body.language).toBe('fr');
  });

  it('gives the same answer for a wrong password and an unknown user', async () => {
    const wrong = await ctx.anonymous.post('/auth/login', { username: 'admin', password: 'nope' });
    const unknown = await ctx.anonymous.post('/auth/login', { username: 'x', password: PASSWORD });
    expect(wrong.status).toBe(401);
    expect(unknown.body).toEqual(wrong.body);
  });

  it('blocks cross-origin writes', async () => {
    const evil = client(ctx.web, { origin: 'http://evil.test' });
    expect((await evil.post('/auth/logout')).status).toBe(403);
  });

  it('returns validation problems', async () => {
    const response = await ctx.anonymous.post('/auth/login', { username: '' });
    expect(response.status).toBe(400);
    expect(response.headers['content-type']).toContain('application/problem+json');
    expect(response.body.errors.map((e: { path: string }) => e.path)).toEqual([
      'username',
      'password',
    ]);
  });

  it('closes every session after a password change', async () => {
    const body = { currentPassword: PASSWORD, newPassword: 'another-long-password' };
    expect((await ctx.admin.post('/auth/password', body)).status).toBe(200);
    expect((await ctx.admin.get('/auth/session')).status).toBe(401);
  });

  it('limits login attempts', async () => {
    let status = 0;
    for (let i = 0; i < 12; i++) {
      ({ status } = await ctx.anonymous.post('/auth/login', {
        username: 'admin',
        password: 'nope',
      }));
    }
    expect(status).toBe(429);
  });
});

describe('surfaces', () => {
  it('serves health on both and hides login on the agents port', async () => {
    expect((await ctx.anonymous.get('/health/ready')).status).toBe(200);
    expect((await client(ctx.agents).get('/health/ready')).status).toBe(200);
    expect((await client(ctx.agents).post('/auth/login', {})).status).toBe(401);
  });
});

it('refuses to start with a short secret', () => {
  expect(() => loadConfig({ DATABASE_URL: 'x', APP_SECRET: 'short' })).toThrow(/APP_SECRET/);
});
