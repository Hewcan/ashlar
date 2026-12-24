import { sql } from 'drizzle-orm';
import type { App, AppDeps } from '../app.ts';

export async function healthRoutes(app: App, { db }: AppDeps): Promise<void> {
  app.get('/health/live', { schema: { hide: true } }, async () => ({ status: 'ok' }));
  app.get('/health/ready', { schema: { hide: true } }, async (request, reply) => {
    try {
      await db.execute(sql`select 1`);
      return { status: 'ok' };
    } catch (error) {
      request.log.error({ err: error }, 'Database not ready');
      return reply.status(503).send({ status: 'unavailable' });
    }
  });
}
