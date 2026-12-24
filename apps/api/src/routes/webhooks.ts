import {
  deliveryDetailSchema,
  deliveryQuerySchema,
  deliverySchema,
  okSchema,
  webhookConfigSchema,
  webhookCreateSchema,
  webhookSchema,
  webhookSecretSchema,
  webhookUpdateSchema,
} from '@ashlar/shared';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { App, AppDeps } from '../app.ts';
import { allowedHosts } from '../lib/outbound.ts';
import { getBoard } from '../services/boards.ts';
import * as service from '../services/webhooks.ts';

const boardParams = z.object({ key: z.string() });
const itemParams = boardParams.extend({ id: z.uuid() });
const tags = ['webhooks'];

export async function webhookRoutes(app: App, { db, config }: AppDeps): Promise<void> {
  const administer = (request: FastifyRequest, key: string) =>
    getBoard(db, request.principal!, key, 'admin');

  app.get(
    '/webhook-config',
    {
      schema: {
        tags,
        summary: 'Hosts that webhooks may call',
        response: { 200: webhookConfigSchema },
      },
    },
    async () => ({ allowedHosts: allowedHosts(config), n8nUrl: config.N8N_URL ?? null }),
  );
  app.get(
    '/boards/:key/webhooks',
    {
      schema: {
        tags,
        summary: 'List the webhooks of a board',
        params: boardParams,
        response: { 200: z.array(webhookSchema) },
      },
    },
    async (request) => service.listWebhooks(db, await administer(request, request.params.key)),
  );
  app.post(
    '/boards/:key/webhooks',
    {
      config: { audit: 'webhook.create' },
      schema: {
        tags,
        summary: 'Create a webhook',
        params: boardParams,
        body: webhookCreateSchema,
        response: { 201: webhookSecretSchema },
      },
    },
    async (request, reply) => {
      const board = await administer(request, request.params.key);
      return reply.status(201).send(await service.createWebhook(db, config, board, request.body));
    },
  );
  app.patch(
    '/boards/:key/webhooks/:id',
    {
      config: { audit: 'webhook.update' },
      schema: {
        tags,
        summary: 'Change a webhook',
        params: itemParams,
        body: webhookUpdateSchema,
        response: { 200: webhookSchema },
      },
    },
    async (request) => {
      const board = await administer(request, request.params.key);
      return service.updateWebhook(db, config, board, request.params.id, request.body);
    },
  );
  app.delete(
    '/boards/:key/webhooks/:id',
    {
      config: { audit: 'webhook.delete' },
      schema: {
        tags,
        summary: 'Delete a webhook and its deliveries',
        params: itemParams,
        response: { 200: okSchema },
      },
    },
    async (request) => {
      await service.deleteWebhook(
        db,
        await administer(request, request.params.key),
        request.params.id,
      );
      return { ok: true as const };
    },
  );
  app.post(
    '/boards/:key/webhooks/:id/test',
    {
      schema: {
        tags,
        summary: 'Send a test event, even if the webhook is inactive',
        params: itemParams,
        response: { 201: deliverySchema },
      },
    },
    async (request, reply) => {
      const board = await administer(request, request.params.key);
      const delivery = await service.sendTest(db, request.principal!, board, request.params.id);
      return reply.status(201).send(delivery);
    },
  );

  app.get(
    '/boards/:key/deliveries',
    {
      schema: {
        tags,
        summary: 'Delivery log, newest first',
        params: boardParams,
        querystring: deliveryQuerySchema,
        response: { 200: z.array(deliverySchema) },
      },
    },
    async (request) =>
      service.listDeliveries(db, await administer(request, request.params.key), request.query),
  );
  app.get(
    '/boards/:key/deliveries/:id',
    {
      schema: {
        tags,
        summary: 'Payload and answer of a delivery',
        params: itemParams,
        response: { 200: deliveryDetailSchema },
      },
    },
    async (request) =>
      service.getDelivery(db, await administer(request, request.params.key), request.params.id),
  );
  app.post(
    '/boards/:key/deliveries/:id/resend',
    {
      schema: {
        tags,
        summary: 'Send the same event again',
        params: itemParams,
        response: { 201: deliverySchema },
      },
    },
    async (request, reply) => {
      const board = await administer(request, request.params.key);
      return reply.status(201).send(await service.resend(db, board, request.params.id));
    },
  );
}
