import {
  notificationSettingsSchema,
  okSchema,
  pushConfigSchema,
  pushSubscriptionSchema,
} from '@ashlar/shared';
import type { App, AppDeps } from '../app.ts';
import { saveSettings } from '../services/notifications.ts';
import * as service from '../services/push.ts';

const tags = ['notifications'];
const ok = { ok: true as const };

/** Only on the web port: notifications belong to the person, not to agents. */
export async function pushRoutes(app: App, { db, config }: AppDeps): Promise<void> {
  app.get('/notifications', { schema: { tags, response: { 200: pushConfigSchema } } }, () =>
    service.pushConfig(db, config),
  );
  app.put(
    '/notifications/settings',
    {
      config: { audit: 'notifications.settings' },
      schema: {
        tags,
        body: notificationSettingsSchema,
        response: { 200: notificationSettingsSchema },
      },
    },
    (request) => saveSettings(db, request.body),
  );
  app.post(
    '/notifications/subscriptions',
    { schema: { tags, body: pushSubscriptionSchema, response: { 200: okSchema } } },
    async (request) => {
      await service.subscribe(db, request.body);
      return ok;
    },
  );
  app.post(
    '/notifications/unsubscribe',
    {
      schema: {
        tags,
        body: pushSubscriptionSchema.pick({ endpoint: true }),
        response: { 200: okSchema },
      },
    },
    async (request) => {
      await service.unsubscribe(db, request.body.endpoint);
      return ok;
    },
  );
  app.post('/notifications/test', { schema: { tags, response: { 200: okSchema } } }, async () => {
    await service.sendTestNotification(db);
    return ok;
  });
}
