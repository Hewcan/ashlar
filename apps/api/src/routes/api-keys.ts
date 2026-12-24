import {
  apiKeyCreateSchema,
  apiKeyRotateSchema,
  apiKeySchema,
  apiKeySecretSchema,
  apiKeyUpdateSchema,
  auditEntrySchema,
  auditQuerySchema,
} from '@ashlar/shared';
import { desc, lt } from 'drizzle-orm';
import { z } from 'zod';
import type { App, AppDeps } from '../app.ts';
import { auditLog } from '../db/schema.ts';
import * as service from '../services/api-keys.ts';

const params = z.object({ id: z.uuid() });

/** Only on the web port: an API key can never manage other keys. */
export async function apiKeyRoutes(app: App, { db }: AppDeps): Promise<void> {
  app.get(
    '/api-keys',
    { schema: { tags: ['api-keys'], response: { 200: z.array(apiKeySchema) } } },
    () => service.listKeys(db),
  );
  app.post(
    '/api-keys',
    {
      config: { audit: 'api_key.create' },
      schema: {
        tags: ['api-keys'],
        body: apiKeyCreateSchema,
        response: { 201: apiKeySecretSchema },
      },
    },
    async (request, reply) => reply.status(201).send(await service.createKey(db, request.body)),
  );
  app.patch(
    '/api-keys/:id',
    {
      config: { audit: 'api_key.update' },
      schema: {
        tags: ['api-keys'],
        params,
        body: apiKeyUpdateSchema,
        response: { 200: apiKeySchema },
      },
    },
    (request) => service.updateKey(db, request.params.id, request.body),
  );
  app.post(
    '/api-keys/:id/rotate',
    {
      config: { audit: 'api_key.rotate' },
      schema: {
        tags: ['api-keys'],
        params,
        body: apiKeyRotateSchema,
        response: { 200: apiKeySecretSchema },
      },
    },
    (request) => service.rotateKey(db, request.params.id, request.body.graceHours),
  );
  app.post(
    '/api-keys/:id/revoke',
    {
      config: { audit: 'api_key.revoke' },
      schema: { tags: ['api-keys'], params, response: { 200: apiKeySchema } },
    },
    (request) => service.revokeKey(db, request.params.id),
  );

  app.get(
    '/audit',
    {
      schema: {
        tags: ['audit'],
        querystring: auditQuerySchema,
        response: { 200: z.array(auditEntrySchema) },
      },
    },
    async ({ query }) => {
      const rows = await db
        .select()
        .from(auditLog)
        .where(query.before ? lt(auditLog.at, new Date(query.before)) : undefined)
        .orderBy(desc(auditLog.at))
        .limit(query.limit);
      return rows.map((row) => ({ ...row, at: row.at.toISOString() }));
    },
  );
}
