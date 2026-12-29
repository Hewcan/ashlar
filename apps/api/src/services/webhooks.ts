import type {
  Delivery,
  DeliveryDetail,
  deliveryQuerySchema,
  Webhook,
  webhookCreateSchema,
  webhookRuleInputSchema,
  WebhookSecret,
  webhookUpdateSchema,
} from '@ashlar/shared';
import { and, asc, desc, eq, inArray, isNull, lt } from 'drizzle-orm';
import type { z } from 'zod';
import type { Config } from '../config.ts';
import type { Db, Executor, Tx } from '../db/client.ts';
import {
  apiKeys,
  labels,
  statuses,
  tasks,
  webhookDeliveries,
  webhookRules,
  webhooks,
} from '../db/schema.ts';
import type { Principal } from '../lib/access.ts';
import { encrypt, randomToken } from '../lib/crypto.ts';
import { badRequest, notFound } from '../lib/errors.ts';
import { allowedHosts, isAllowed } from '../lib/outbound.ts';
import { type BoardRow, findAgent } from './boards.ts';
import { buildPayload } from './events.ts';
import { taskDetails, USER } from './task-view.ts';

type RuleInput = z.output<typeof webhookRuleInputSchema>;

async function load(db: Executor, boardId: string, id?: string): Promise<Webhook[]> {
  const rows = await db
    .select()
    .from(webhooks)
    .where(and(eq(webhooks.boardId, boardId), id ? eq(webhooks.id, id) : undefined))
    .orderBy(asc(webhooks.createdAt));
  if (rows.length === 0) return [];
  const rules = await db
    .select()
    .from(webhookRules)
    .where(
      inArray(
        webhookRules.webhookId,
        rows.map((row) => row.id),
      ),
    )
    .orderBy(asc(webhookRules.position));
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    url: row.url,
    active: row.active,
    rules: rules
      .filter((rule) => rule.webhookId === row.id)
      .map(({ webhookId: _webhookId, position: _position, ...rule }) => rule),
    createdAt: row.createdAt.toISOString(),
  }));
}

export const listWebhooks = (db: Db, board: BoardRow) => load(db, board.id);

async function getWebhook(db: Executor, board: BoardRow, id: string): Promise<Webhook> {
  const [webhook] = await load(db, board.id, id);
  if (!webhook) throw notFound('Webhook');
  return webhook;
}

function requireAllowed(config: Config, url: string): void {
  if (!isAllowed(url, allowedHosts(config))) {
    throw badRequest('url_not_allowed', 'Add the host to WEBHOOK_ALLOWED_HOSTS');
  }
}

/** Every reference must exist and belong to this board. */
async function checkReferences(tx: Tx, board: BoardRow, rules: RuleInput[]): Promise<void> {
  const present = <T>(values: (T | null)[]) => [...new Set(values.filter((v) => v !== null))];
  const statusIds = present(rules.flatMap((rule) => [rule.fromStatusId, rule.toStatusId]));
  const labelIds = present(rules.map((rule) => rule.labelId));
  const keyIds = present(rules.map((rule) => rule.ignoreApiKeyId));
  if (statusIds.length) {
    const found = await tx.$count(
      statuses,
      and(eq(statuses.boardId, board.id), inArray(statuses.id, statusIds)),
    );
    if (found !== statusIds.length) throw badRequest('unknown_status', 'Unknown status in a rule');
  }
  if (labelIds.length) {
    const found = await tx.$count(
      labels,
      and(eq(labels.boardId, board.id), inArray(labels.id, labelIds)),
    );
    if (found !== labelIds.length) throw badRequest('unknown_label', 'Unknown label in a rule');
  }
  if (keyIds.length && (await tx.$count(apiKeys, inArray(apiKeys.id, keyIds))) !== keyIds.length) {
    throw badRequest('unknown_api_key', 'Unknown API key in a rule');
  }
  for (const slug of present(rules.map((rule) => rule.assignee))) {
    if (slug !== USER.slug) await findAgent(tx, slug);
  }
}

async function setRules(tx: Tx, board: BoardRow, webhookId: string, rules: RuleInput[]) {
  await checkReferences(tx, board, rules);
  await tx.delete(webhookRules).where(eq(webhookRules.webhookId, webhookId));
  if (rules.length === 0) return;
  await tx
    .insert(webhookRules)
    .values(rules.map((rule, position) => ({ ...rule, webhookId, position })));
}

export async function createWebhook(
  db: Db,
  config: Config,
  board: BoardRow,
  input: z.output<typeof webhookCreateSchema>,
): Promise<WebhookSecret> {
  requireAllowed(config, input.url);
  const secret = input.secret ?? randomToken();
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(webhooks)
      .values({
        boardId: board.id,
        name: input.name,
        url: input.url,
        active: input.active,
        secret: encrypt(secret, config.APP_SECRET),
      })
      .returning({ id: webhooks.id });
    await setRules(tx, board, row!.id, input.rules);
    return { secret, webhook: await getWebhook(tx, board, row!.id) };
  });
}

export async function updateWebhook(
  db: Db,
  config: Config,
  board: BoardRow,
  id: string,
  input: z.output<typeof webhookUpdateSchema>,
): Promise<Webhook> {
  const current = await getWebhook(db, board, id);
  if (input.url !== undefined) requireAllowed(config, input.url);
  return db.transaction(async (tx) => {
    await tx
      .update(webhooks)
      .set({
        name: input.name ?? current.name,
        url: input.url ?? current.url,
        active: input.active ?? current.active,
        ...(input.secret && { secret: encrypt(input.secret, config.APP_SECRET) }),
      })
      .where(eq(webhooks.id, id));
    if (input.rules) await setRules(tx, board, id, input.rules);
    return getWebhook(tx, board, id);
  });
}

export async function deleteWebhook(db: Db, board: BoardRow, id: string): Promise<void> {
  await getWebhook(db, board, id);
  await db.delete(webhooks).where(eq(webhooks.id, id));
}

/** Queues a sample with the real format, using the latest task of the board if there is one. */
export async function sendTest(
  db: Db,
  principal: Principal,
  board: BoardRow,
  id: string,
): Promise<Delivery> {
  await getWebhook(db, board, id);
  const [latest] = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(eq(tasks.boardId, board.id), isNull(tasks.deletedAt)))
    .orderBy(desc(tasks.number))
    .limit(1);
  const task = latest && (await taskDetails(db, latest.id));
  const payload = await buildPayload(db, principal, {
    type: 'webhook.test',
    boardId: board.id,
    task,
  });
  return enqueue(db, board, {
    webhookId: id,
    eventId: payload.id,
    event: 'webhook.test',
    taskKey: task?.key ?? null,
    body: payload.body,
  });
}

type NewDelivery = Pick<
  typeof webhookDeliveries.$inferInsert,
  'webhookId' | 'eventId' | 'event' | 'taskKey' | 'body'
>;

async function enqueue(db: Db, board: BoardRow, values: NewDelivery): Promise<Delivery> {
  const [row] = await db
    .insert(webhookDeliveries)
    .values({ ...values, boardId: board.id })
    .returning({ id: webhookDeliveries.id });
  return getDelivery(db, board, row!.id);
}

// --- Deliveries -----------------------------------------------------------

const selectDeliveries = (db: Db) =>
  db
    .select({ delivery: webhookDeliveries, webhookName: webhooks.name })
    .from(webhookDeliveries)
    .innerJoin(webhooks, eq(webhooks.id, webhookDeliveries.webhookId))
    .$dynamic();

function toDelivery({
  delivery,
  webhookName,
}: Awaited<ReturnType<typeof selectDeliveries>>[number]): Delivery {
  return {
    id: delivery.id,
    eventId: delivery.eventId,
    webhook: { id: delivery.webhookId, name: webhookName },
    event: delivery.event,
    task: delivery.taskKey,
    status: delivery.status,
    attempts: delivery.attempts,
    nextAttemptAt: delivery.nextAttemptAt?.toISOString() ?? null,
    responseStatus: delivery.responseStatus,
    error: delivery.error,
    durationMs: delivery.durationMs,
    createdAt: delivery.createdAt.toISOString(),
    deliveredAt: delivery.deliveredAt?.toISOString() ?? null,
  };
}

export async function listDeliveries(
  db: Db,
  board: BoardRow,
  query: z.output<typeof deliveryQuerySchema>,
): Promise<Delivery[]> {
  const rows = await selectDeliveries(db)
    .where(
      and(
        eq(webhookDeliveries.boardId, board.id),
        query.webhook ? eq(webhookDeliveries.webhookId, query.webhook) : undefined,
        query.status ? eq(webhookDeliveries.status, query.status) : undefined,
        query.before ? lt(webhookDeliveries.createdAt, new Date(query.before)) : undefined,
      ),
    )
    .orderBy(desc(webhookDeliveries.createdAt))
    .limit(query.limit);
  return rows.map(toDelivery);
}

export async function getDelivery(db: Db, board: BoardRow, id: string): Promise<DeliveryDetail> {
  const [row] = await selectDeliveries(db).where(
    and(eq(webhookDeliveries.id, id), eq(webhookDeliveries.boardId, board.id)),
  );
  if (!row) throw notFound('Delivery');
  return {
    ...toDelivery(row),
    payload: JSON.parse(row.delivery.body),
    responseBody: row.delivery.responseBody,
  };
}

/** Sends the same event again as a new delivery, so the original stays in the log. */
export async function resend(db: Db, board: BoardRow, id: string): Promise<Delivery> {
  const [original] = await db
    .select()
    .from(webhookDeliveries)
    .where(and(eq(webhookDeliveries.id, id), eq(webhookDeliveries.boardId, board.id)));
  if (!original) throw notFound('Delivery');
  const { webhookId, eventId, event, taskKey, body } = original;
  return enqueue(db, board, { webhookId, eventId, event, taskKey, body });
}
