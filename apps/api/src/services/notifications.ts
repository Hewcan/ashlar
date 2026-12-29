import {
  type NotificationSettings,
  notificationSettingsSchema,
  type StatusCategory,
  type Task,
} from '@ashlar/shared';
import { eq } from 'drizzle-orm';
import type { Executor } from '../db/client.ts';
import { boards, notifications, pushSubscriptions, settings } from '../db/schema.ts';
import type { Principal } from '../lib/access.ts';
import { getMessages } from './language.ts';

const KEY = 'notifications';
const DEFAULTS: NotificationSettings = { taskReview: true, webhookFailed: true };

export async function getSettings(db: Executor): Promise<NotificationSettings> {
  const [row] = await db.select().from(settings).where(eq(settings.key, KEY));
  const stored = notificationSettingsSchema.partial().safeParse(row?.value);
  return { ...DEFAULTS, ...(stored.success ? stored.data : {}) };
}

export async function saveSettings(
  db: Executor,
  value: NotificationSettings,
): Promise<NotificationSettings> {
  await db
    .insert(settings)
    .values({ key: KEY, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } });
  return value;
}

async function notify(
  db: Executor,
  kind: keyof NotificationSettings,
  message: Pick<typeof notifications.$inferInsert, 'title' | 'body' | 'url'>,
): Promise<void> {
  if (!(await getSettings(db))[kind]) return;
  if ((await db.$count(pushSubscriptions)) === 0) return;
  await db.insert(notifications).values(message);
}

/** Tells the user that something awaits their review, unless they moved it themselves. */
export async function notifyReview(
  db: Executor,
  principal: Principal,
  task: Task,
  from?: StatusCategory,
): Promise<void> {
  const { type, name } = principal.actor;
  if (task.status.category !== 'review' || from === 'review' || type === 'user') return;
  await notify(db, 'taskReview', {
    title: `${task.key} · ${task.status.name}`,
    body: `${task.title} (${name})`,
    url: `/b/${task.board}?task=${task.key}`,
  });
}

export async function notifyWebhookFailure(
  db: Executor,
  boardId: string,
  webhook: { name: string; event: string },
): Promise<void> {
  const [board] = await db.select().from(boards).where(eq(boards.id, boardId));
  if (!board) return;
  const { push } = await getMessages(db);
  await notify(db, 'webhookFailed', {
    title: push.webhookFailed(webhook.name),
    body: push.webhookFailedBody(board.name, webhook.event),
    url: `/b/${board.key}/webhooks`,
  });
}
