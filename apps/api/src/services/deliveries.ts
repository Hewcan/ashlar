import { and, eq, sql } from 'drizzle-orm';
import type { Config } from '../config.ts';
import type { Db } from '../db/client.ts';
import { webhookDeliveries, webhooks } from '../db/schema.ts';
import { decrypt, signPayload } from '../lib/crypto.ts';
import { allowedHosts, isAllowed, type OutboundResult, post } from '../lib/outbound.ts';
import { notifyWebhookFailure } from './notifications.ts';

export const MAX_ATTEMPTS = 8;
const BATCH = 10;
/** Longer than the request timeout: a delivery is only retried by others if its worker died. */
const LEASE_SECONDS = 60;
const FIRST_DELAY_MS = 30_000;
const MAX_DELAY_MS = 4 * 3_600_000;

/** Wait after the given failed attempt: 30 s, 2 min, 8 min, 32 min, 2 h, and then every 4 h. */
export function retryDelay(attempt: number, random = Math.random()): number {
  const base = Math.min(FIRST_DELAY_MS * 4 ** (attempt - 1), MAX_DELAY_MS);
  return Math.round(base * (1 + random * 0.2));
}

async function takeBatch(db: Db) {
  const { rows } = await db.execute<{ id: string }>(sql`
    update ${webhookDeliveries} set
      attempts = attempts + 1,
      next_attempt_at = now() + make_interval(secs => ${LEASE_SECONDS})
    where id in (
      select id from ${webhookDeliveries}
      where status = 'pending' and next_attempt_at <= now()
      order by next_attempt_at limit ${BATCH}
      for update skip locked
    )
    returning id`);
  return rows.map((row) => row.id);
}

async function attempt(db: Db, config: Config, id: string): Promise<void> {
  const [row] = await db
    .select({
      delivery: webhookDeliveries,
      url: webhooks.url,
      name: webhooks.name,
      secret: webhooks.secret,
    })
    .from(webhookDeliveries)
    .innerJoin(webhooks, eq(webhooks.id, webhookDeliveries.webhookId))
    .where(eq(webhookDeliveries.id, id));
  if (!row) return;
  const { delivery, url } = row;

  let result: OutboundResult;
  // Checked again because the allowed hosts may have changed since the webhook was saved.
  if (!isAllowed(url, allowedHosts(config))) {
    result = {
      status: null,
      body: null,
      durationMs: 0,
      error: 'Host not in WEBHOOK_ALLOWED_HOSTS',
    };
  } else {
    result = await post(url, delivery.body, {
      'content-type': 'application/json',
      'user-agent': 'Ashlar-Webhooks/1.0',
      'x-ashlar-event': delivery.event,
      'x-ashlar-event-id': delivery.eventId,
      'x-ashlar-delivery': delivery.id,
      'x-ashlar-signature': signPayload(decrypt(row.secret, config.APP_SECRET), delivery.body),
    });
  }

  const now = Date.now();
  const status = !result.error
    ? 'delivered'
    : delivery.attempts >= MAX_ATTEMPTS
      ? 'failed'
      : 'pending';
  const [saved] = await db
    .update(webhookDeliveries)
    .set({
      status,
      nextAttemptAt: status === 'pending' ? new Date(now + retryDelay(delivery.attempts)) : null,
      responseStatus: result.status,
      responseBody: result.body,
      error: result.error,
      durationMs: result.durationMs,
      deliveredAt: status === 'delivered' ? new Date(now) : null,
    })
    .where(and(eq(webhookDeliveries.id, id), eq(webhookDeliveries.attempts, delivery.attempts)))
    .returning({ id: webhookDeliveries.id });
  if (saved && status === 'failed') {
    await notifyWebhookFailure(db, delivery.boardId, { name: row.name, event: delivery.event });
  }
}

/** Sends everything that is due. Several workers can run it at once without duplicating work. */
export async function deliverDue(db: Db, config: Config, signal?: AbortSignal): Promise<number> {
  let sent = 0;
  while (!signal?.aborted) {
    const ids = await takeBatch(db);
    await Promise.all(ids.map((id) => attempt(db, config, id)));
    sent += ids.length;
    if (ids.length < BATCH) break;
  }
  return sent;
}
