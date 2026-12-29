import type { PushConfig, pushSubscriptionSchema } from '@ashlar/shared';
import { eq, lt } from 'drizzle-orm';
import { generateVAPIDKeys, sendNotification } from 'web-push';
import { z } from 'zod';
import type { Config } from '../config.ts';
import type { Db } from '../db/client.ts';
import { notifications, pushSubscriptions, settings } from '../db/schema.ts';
import { decrypt, encrypt } from '../lib/crypto.ts';
import { badRequest } from '../lib/errors.ts';
import { getMessages } from './language.ts';
import { getSettings } from './notifications.ts';

const VAPID_KEY = 'vapid';
const MAX_AGE_MS = 24 * 3_600_000;
const vapidSchema = z.object({ publicKey: z.string(), privateKey: z.string() });

/** Push services of the main browsers. Anything else could be used to probe the network. */
const PUSH_HOSTS = [
  'fcm.googleapis.com',
  'push.services.mozilla.com',
  'push.apple.com',
  'notify.windows.com',
];

export function isPushService(endpoint: string): boolean {
  const { protocol, hostname, port } = new URL(endpoint);
  const known = PUSH_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`));
  return protocol === 'https:' && !port && known;
}

/** The key pair is created on first use and never changes: devices are tied to it. */
async function vapidKeys(db: Db, config: Config) {
  const read = async () => {
    const [row] = await db.select().from(settings).where(eq(settings.key, VAPID_KEY));
    return row && vapidSchema.parse(row.value);
  };
  let stored = await read();
  if (!stored) {
    const { publicKey, privateKey } = generateVAPIDKeys();
    const value = { publicKey, privateKey: encrypt(privateKey, config.APP_SECRET) };
    await db.insert(settings).values({ key: VAPID_KEY, value }).onConflictDoNothing();
    stored = (await read())!;
  }
  return {
    publicKey: stored.publicKey,
    privateKey: decrypt(stored.privateKey, config.APP_SECRET),
  };
}

export async function pushConfig(db: Db, config: Config): Promise<PushConfig> {
  return {
    publicKey: (await vapidKeys(db, config)).publicKey,
    subscriptions: await db.$count(pushSubscriptions),
    settings: await getSettings(db),
  };
}

export async function subscribe(
  db: Db,
  { endpoint, keys }: z.output<typeof pushSubscriptionSchema>,
): Promise<void> {
  if (!isPushService(endpoint)) throw badRequest('unknown_push_service', 'Unknown push service');
  await db
    .insert(pushSubscriptions)
    .values({ endpoint, ...keys })
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: keys });
}

export async function unsubscribe(db: Db, endpoint: string): Promise<void> {
  await db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint));
}

export async function sendTestNotification(db: Db): Promise<void> {
  await db.insert(notifications).values({
    title: 'Ashlar',
    body: (await getMessages(db)).push.test,
    url: '/ajustes',
  });
}

type Sender = typeof sendNotification;

/**
 * Sends the outbox to every device. Rows are deleted first: a lost notification is better
 * than a repeated one. Subscriptions that the browser has dropped are removed.
 */
export async function sendPending(
  db: Db,
  config: Config,
  send: Sender = sendNotification,
): Promise<number> {
  await db
    .delete(notifications)
    .where(lt(notifications.createdAt, new Date(Date.now() - MAX_AGE_MS)));
  const messages = await db.delete(notifications).returning();
  if (messages.length === 0) return 0;

  const devices = await db.select().from(pushSubscriptions);
  const isPublic = config.PUBLIC_URL.startsWith('https:');
  const vapidDetails = {
    ...(await vapidKeys(db, config)),
    subject: isPublic ? config.PUBLIC_URL : 'mailto:ashlar@example.com',
  };
  const results = await Promise.allSettled(
    messages.flatMap(({ title, body, url }) =>
      devices.map(async ({ endpoint, p256dh, auth }) => {
        try {
          await send({ endpoint, keys: { p256dh, auth } }, JSON.stringify({ title, body, url }), {
            vapidDetails,
            TTL: MAX_AGE_MS / 1000,
            timeout: 10_000,
          });
        } catch (error) {
          const { statusCode } = error as { statusCode?: number };
          if (statusCode !== 404 && statusCode !== 410) throw error;
          await unsubscribe(db, endpoint);
        }
      }),
    ),
  );
  const failed = results.flatMap((result) => (result.status === 'rejected' ? [result.reason] : []));
  if (failed.length > 0) throw new AggregateError(failed, 'Some notifications were not sent');
  return messages.length;
}
