import {
  changePasswordSchema,
  languageSchema,
  loginSchema,
  okSchema,
  sessionSchema,
} from '@ashlar/shared';
import type { App, AppDeps } from '../app.ts';
import { SESSION_COOKIE } from '../auth.ts';
import { changePassword, login, logout } from '../services/auth.ts';
import { getLanguage, saveLanguage } from '../services/language.ts';

export async function authRoutes(app: App, { db, config }: AppDeps): Promise<void> {
  const cookieOptions = {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: config.PUBLIC_URL.startsWith('https:'),
  } as const;
  const strictLimit = { max: 10, timeWindow: '5 minutes' };

  app.post(
    '/auth/login',
    {
      config: { public: true, rateLimit: strictLimit, audit: 'auth.login' },
      schema: { tags: ['auth'], body: loginSchema, response: { 200: sessionSchema } },
    },
    async (request, reply) => {
      const session = await login(db, {
        ...request.body,
        ip: request.ip,
        userAgent: request.headers['user-agent'],
      });
      reply.setCookie(SESSION_COOKIE, session.token, {
        ...cookieOptions,
        expires: session.expiresAt,
      });
      return { username: session.username, language: await getLanguage(db) };
    },
  );

  app.post(
    '/auth/logout',
    { config: { public: true }, schema: { tags: ['auth'], response: { 200: okSchema } } },
    async (request, reply) => {
      const token = request.cookies[SESSION_COOKIE];
      if (token) await logout(db, token);
      reply.clearCookie(SESSION_COOKIE, cookieOptions);
      return { ok: true as const };
    },
  );

  app.get(
    '/auth/session',
    { schema: { tags: ['auth'], response: { 200: sessionSchema } } },
    async (request) => ({
      username: request.principal!.actor.name,
      language: await getLanguage(db),
    }),
  );

  app.put(
    '/auth/language',
    {
      config: { audit: 'auth.language' },
      schema: { tags: ['auth'], body: languageSchema, response: { 200: languageSchema } },
    },
    async (request) => {
      await saveLanguage(db, request.body.language);
      return request.body;
    },
  );

  app.post(
    '/auth/password',
    {
      config: { rateLimit: strictLimit, audit: 'auth.password' },
      schema: { tags: ['auth'], body: changePasswordSchema, response: { 200: okSchema } },
    },
    async (request, reply) => {
      await changePassword(db, request.body.currentPassword, request.body.newPassword);
      reply.clearCookie(SESSION_COOKIE, cookieOptions);
      return { ok: true as const };
    },
  );
}
