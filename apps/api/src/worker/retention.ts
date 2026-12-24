import { and, lt, ne } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { auditLog, sessions, webhookDeliveries } from '../db/schema.ts';

const DELIVERY_DAYS = 30;
const AUDIT_DAYS = 365;

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);

/** Keeps the tables that grow on their own at a bounded size. */
export async function purgeOldRows(db: Db): Promise<void> {
  await db
    .delete(webhookDeliveries)
    .where(
      and(
        lt(webhookDeliveries.createdAt, daysAgo(DELIVERY_DAYS)),
        ne(webhookDeliveries.status, 'pending'),
      ),
    );
  await db.delete(auditLog).where(lt(auditLog.at, daysAgo(AUDIT_DAYS)));
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
}
