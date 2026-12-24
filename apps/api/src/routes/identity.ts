import { identitySchema } from '@ashlar/shared';
import { eq, inArray } from 'drizzle-orm';
import type { App, AppDeps } from '../app.ts';
import { agents, boards } from '../db/schema.ts';

export async function identityRoutes(app: App, { db }: AppDeps): Promise<void> {
  app.get(
    '/me',
    {
      schema: {
        tags: ['identity'],
        summary: 'Who am I and what can I do',
        response: { 200: identitySchema },
      },
    },
    async (request) => {
      const principal = request.principal!;
      const rows = principal.boards.size
        ? await db
            .select({ id: boards.id, key: boards.key })
            .from(boards)
            .where(inArray(boards.id, [...principal.boards.keys()]))
        : [];
      const [agent] = principal.agentId
        ? await db.select().from(agents).where(eq(agents.id, principal.agentId))
        : [];
      return {
        actor: principal.actor,
        agent: agent?.slug ?? null,
        allBoards: principal.allBoards,
        boards: rows.map(({ id, key }) => ({ board: key, scope: principal.boards.get(id)! })),
      };
    },
  );
}
