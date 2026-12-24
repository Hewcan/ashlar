import type { App, AppDeps } from './app.ts';
import { auditLog } from './db/schema.ts';

const asRecord = (value: unknown) =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {};

/** Records routes that declare `config.audit`, whatever their outcome. Values are never stored. */
export function registerAudit(app: App, { db }: AppDeps): void {
  app.addHook('onResponse', async (request, reply) => {
    const action = request.routeOptions.config.audit;
    if (!action) return;
    const params = asRecord(request.params);
    const body = asRecord(request.body);
    const target = [params.key ?? body.key, params.id ?? body.name].filter(Boolean).join(' ');
    try {
      await db.insert(auditLog).values({
        actor: request.principal?.actor ?? null,
        ip: request.ip,
        action,
        target: target.slice(0, 200) || null,
        fields: Object.keys(body).slice(0, 50),
        status: reply.statusCode,
      });
    } catch (error) {
      request.log.error({ err: error, action }, 'Could not write the audit log');
    }
  });
}
