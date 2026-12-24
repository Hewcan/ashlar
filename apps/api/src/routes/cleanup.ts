import {
  cleanupItemSchema,
  cleanupResultInputSchema,
  cleanupResultSchema,
  taskKeySchema,
} from '@ashlar/shared';
import { z } from 'zod';
import type { App, AppDeps } from '../app.ts';
import type { Principal } from '../lib/access.ts';
import { getBoard } from '../services/boards.ts';
import * as service from '../services/cleanup.ts';

const tags = ['cleanup'];
const boardQuery = z.object({ board: z.string().optional().describe('Board key') });

export async function cleanupRoutes(app: App, { db }: AppDeps): Promise<void> {
  const boardOf = async (principal: Principal, key?: string) =>
    key ? getBoard(db, principal, key, 'read') : undefined;

  app.get(
    '/cleanup/due',
    {
      schema: {
        tags,
        summary: 'Branches of finished tasks that can be cleaned up',
        description:
          'Ashlar never touches repositories. Follow `action`: `delete`, `verify` (delete only ' +
          'after checking that it is merged) or `report_only` (never delete).',
        querystring: boardQuery,
        response: { 200: z.array(cleanupItemSchema) },
      },
    },
    async ({ principal, query }) =>
      service.listDue(db, principal!, await boardOf(principal!, query.board)),
  );
  app.get(
    '/cleanup/results',
    {
      schema: {
        tags,
        summary: 'Recorded results, newest first',
        querystring: boardQuery.extend({
          limit: z.coerce.number().int().min(1).max(200).default(50),
        }),
        response: { 200: z.array(cleanupResultSchema) },
      },
    },
    async ({ principal, query }) => {
      const board = await boardOf(principal!, query.board);
      return service.listResults(db, principal!, board, query.limit);
    },
  );
  app.post(
    '/tasks/:key/cleanup-result',
    {
      schema: {
        tags,
        summary: 'Record what happened with the branch of a task',
        params: z.object({ key: taskKeySchema }),
        body: cleanupResultInputSchema,
        response: { 201: cleanupResultSchema },
      },
    },
    async ({ principal, params, body }, reply) =>
      reply.status(201).send(await service.recordResult(db, principal!, params.key, body)),
  );
}
