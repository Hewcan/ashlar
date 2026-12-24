import { sprintSchema, sprintSummarySchema } from '@ashlar/shared';
import { z } from 'zod';
import type { App, AppDeps } from '../app.ts';
import { getBoard } from '../services/boards.ts';
import { listSprints, sprintSummary } from '../services/sprints.ts';

const tags = ['sprints'];

export async function sprintRoutes(app: App, { db }: AppDeps): Promise<void> {
  app.get(
    '/boards/:key/sprints',
    {
      schema: {
        tags,
        summary: 'Sprints: active, planned and then closed ones from newest to oldest',
        params: z.object({ key: z.string() }),
        querystring: z.object({ limit: z.coerce.number().int().min(1).max(200).default(30) }),
        response: { 200: z.array(sprintSchema) },
      },
    },
    async ({ principal, params, query }) => {
      const board = await getBoard(db, principal!, params.key, 'read');
      return listSprints(db, board.id, query.limit);
    },
  );
  app.get(
    '/boards/:key/sprints/:ref',
    {
      schema: {
        tags,
        summary: 'Summary of a sprint and its tasks',
        params: z.object({
          key: z.string(),
          ref: z.string().describe('Sprint id, "active" or "next"'),
        }),
        response: { 200: sprintSummarySchema },
      },
    },
    async ({ principal, params }) => {
      const board = await getBoard(db, principal!, params.key, 'read');
      return sprintSummary(db, board.id, params.ref);
    },
  );
}
