import { z } from 'zod';

export const pushSubscriptionSchema = z.object({
  endpoint: z.url({ protocol: /^https$/ }).max(1000),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});
export type PushSubscriptionInput = z.input<typeof pushSubscriptionSchema>;

export const notificationSettingsSchema = z
  .object({
    taskReview: z.boolean().describe('An agent or application moves a task to review'),
    webhookFailed: z.boolean().describe('A webhook runs out of retries'),
  })
  .meta({ id: 'NotificationSettings' });
export type NotificationSettings = z.infer<typeof notificationSettingsSchema>;

export const pushConfigSchema = z
  .object({
    publicKey: z.string().describe('VAPID key for the browser'),
    subscriptions: z.number().int().describe('Devices that receive notifications'),
    settings: notificationSettingsSchema,
  })
  .meta({ id: 'PushConfig' });
export type PushConfig = z.infer<typeof pushConfigSchema>;
