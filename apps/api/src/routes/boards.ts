import {
  agentCreateSchema,
  agentSchema,
  boardCreateSchema,
  boardSchema,
  boardSummarySchema,
  boardUpdateSchema,
  labelCreateSchema,
  labelSchema,
  labelUpdateSchema,
  okSchema,
  statusCreateSchema,
  statusDeleteSchema,
  statusOrderSchema,
  statusSchema,
  statusUpdateSchema,
} from '@ashlar/shared';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { App, AppDeps } from '../app.ts';
import * as service from '../services/boards.ts';

const boardParams = z.object({ key: z.string() });
const itemParams = boardParams.extend({ id: z.uuid() });
const ok = { ok: true as const };

export async function boardRoutes(app: App, { db }: AppDeps): Promise<void> {
  const administer = (request: FastifyRequest, key: string) =>
    service.getBoard(db, request.principal!, key, 'admin');

  app.get(
    '/agents',
    {
      schema: { tags: ['agents'], summary: 'List agents', response: { 200: z.array(agentSchema) } },
    },
    () => service.listAgents(db),
  );
  app.post(
    '/agents',
    {
      config: { audit: 'agent.create' },
      schema: {
        tags: ['agents'],
        summary: 'Register an agent',
        body: agentCreateSchema,
        response: { 201: agentSchema },
      },
    },
    async (request, reply) =>
      reply.status(201).send(await service.createAgent(db, request.principal!, request.body)),
  );

  app.get(
    '/boards',
    {
      schema: {
        tags: ['boards'],
        summary: 'List boards',
        response: { 200: z.array(boardSummarySchema) },
      },
    },
    (request) => service.listBoards(db, request.principal!),
  );
  app.post(
    '/boards',
    {
      config: { audit: 'board.create' },
      schema: {
        tags: ['boards'],
        summary: 'Create a board with the default statuses',
        body: boardCreateSchema,
        response: { 201: boardSchema },
      },
    },
    async (request, reply) =>
      reply.status(201).send(await service.createBoard(db, request.principal!, request.body)),
  );
  app.get(
    '/boards/:key',
    {
      schema: {
        tags: ['boards'],
        summary: 'Get a board with its statuses and labels',
        params: boardParams,
        response: { 200: boardSchema },
      },
    },
    async (request) => {
      const board = await service.getBoard(db, request.principal!, request.params.key, 'read');
      return service.boardDetails(db, board.id);
    },
  );
  app.patch(
    '/boards/:key',
    {
      config: { audit: 'board.update' },
      schema: {
        tags: ['boards'],
        summary: 'Change board settings',
        params: boardParams,
        body: boardUpdateSchema,
        response: { 200: boardSchema },
      },
    },
    async (request) =>
      service.updateBoard(db, await administer(request, request.params.key), request.body),
  );
  app.delete(
    '/boards/:key',
    {
      config: { audit: 'board.delete' },
      schema: {
        tags: ['boards'],
        summary: 'Delete an archived board and all its tasks',
        params: boardParams,
        response: { 200: okSchema },
      },
    },
    async (request) => {
      await service.deleteBoard(db, await administer(request, request.params.key));
      return ok;
    },
  );

  app.post(
    '/boards/:key/statuses',
    {
      config: { audit: 'status.create' },
      schema: {
        tags: ['boards'],
        summary: 'Create a status',
        params: boardParams,
        body: statusCreateSchema,
        response: { 201: statusSchema },
      },
    },
    async (request, reply) => {
      const board = await administer(request, request.params.key);
      return reply.status(201).send(await service.createStatus(db, board, request.body));
    },
  );
  app.put(
    '/boards/:key/statuses/order',
    {
      config: { audit: 'status.reorder' },
      schema: {
        tags: ['boards'],
        summary: 'Reorder statuses',
        params: boardParams,
        body: statusOrderSchema,
        response: { 200: z.array(statusSchema) },
      },
    },
    async (request) =>
      service.reorderStatuses(db, await administer(request, request.params.key), request.body.ids),
  );
  app.patch(
    '/boards/:key/statuses/:id',
    {
      config: { audit: 'status.update' },
      schema: {
        tags: ['boards'],
        summary: 'Change a status',
        params: itemParams,
        body: statusUpdateSchema,
        response: { 200: statusSchema },
      },
    },
    async (request) => {
      const board = await administer(request, request.params.key);
      return service.updateStatus(db, request.principal!, board, request.params.id, request.body);
    },
  );
  app.post(
    '/boards/:key/statuses/:id/delete',
    {
      config: { audit: 'status.delete' },
      schema: {
        tags: ['boards'],
        summary: 'Delete a status, moving its tasks to another one',
        params: itemParams,
        body: statusDeleteSchema,
        response: { 200: okSchema },
      },
    },
    async (request) => {
      const board = await administer(request, request.params.key);
      await service.deleteStatus(
        db,
        request.principal!,
        board,
        request.params.id,
        request.body.moveTo,
      );
      return ok;
    },
  );

  app.post(
    '/boards/:key/labels',
    {
      config: { audit: 'label.create' },
      schema: {
        tags: ['boards'],
        summary: 'Create a label',
        params: boardParams,
        body: labelCreateSchema,
        response: { 201: labelSchema },
      },
    },
    async (request, reply) => {
      const board = await administer(request, request.params.key);
      return reply.status(201).send(await service.createLabel(db, board, request.body));
    },
  );
  app.patch(
    '/boards/:key/labels/:id',
    {
      config: { audit: 'label.update' },
      schema: {
        tags: ['boards'],
        summary: 'Change a label',
        params: itemParams,
        body: labelUpdateSchema,
        response: { 200: labelSchema },
      },
    },
    async (request) => {
      const board = await administer(request, request.params.key);
      return service.updateLabel(db, board, request.params.id, request.body);
    },
  );
  app.delete(
    '/boards/:key/labels/:id',
    {
      config: { audit: 'label.delete' },
      schema: {
        tags: ['boards'],
        summary: 'Delete a label',
        params: itemParams,
        response: { 200: okSchema },
      },
    },
    async (request) => {
      await service.deleteLabel(
        db,
        await administer(request, request.params.key),
        request.params.id,
      );
      return ok;
    },
  );
}
