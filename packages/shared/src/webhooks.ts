import { z } from 'zod';
import { isoDate } from './common.ts';

export const WEBHOOK_EVENTS = [
  'task.created',
  'task.updated',
  'task.status_changed',
  'task.deleted',
  'comment.added',
  'sprint.started',
  'sprint.closed',
  'task.cleanup_due',
] as const;
export const webhookEventSchema = z.enum(WEBHOOK_EVENTS);
export type WebhookEvent = z.infer<typeof webhookEventSchema>;
/** `webhook.test` is only sent by the "send test" action, never by a rule. */
export type DeliveryEvent = WebhookEvent | 'webhook.test';

const ruleFields = {
  event: webhookEventSchema,
  fromStatusId: z.uuid().nullable().describe('Only for task.status_changed. Null: any'),
  toStatusId: z.uuid().nullable().describe('Only for task.status_changed. Null: any'),
  labelId: z.uuid().nullable().describe('The task must have this label. Null: any'),
  assignee: z.string().nullable().describe('"user" or an agent slug. Null: any'),
  ignoreApiKeyId: z
    .uuid()
    .nullable()
    .describe('Ignore changes made with this API key, to avoid loops with n8n'),
};

const TASK_EVENTS: WebhookEvent[] = [
  'task.created',
  'task.updated',
  'task.status_changed',
  'task.deleted',
  'comment.added',
];

export const webhookRuleInputSchema = z
  .object({
    event: ruleFields.event,
    fromStatusId: ruleFields.fromStatusId.default(null),
    toStatusId: ruleFields.toStatusId.default(null),
    labelId: ruleFields.labelId.default(null),
    assignee: ruleFields.assignee.default(null),
    ignoreApiKeyId: ruleFields.ignoreApiKeyId.default(null),
  })
  .refine(
    (rule) => rule.event === 'task.status_changed' || (!rule.fromStatusId && !rule.toStatusId),
    'Statuses only apply to task.status_changed',
  )
  .refine(
    (rule) => TASK_EVENTS.includes(rule.event) || (!rule.labelId && !rule.assignee),
    'Label and assignee only apply to task events',
  );
export type WebhookRuleInput = z.input<typeof webhookRuleInputSchema>;

export const webhookRuleSchema = z
  .object({ id: z.uuid(), ...ruleFields })
  .meta({ id: 'WebhookRule' });
export type WebhookRule = z.infer<typeof webhookRuleSchema>;

export const webhookSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    url: z.string(),
    active: z.boolean(),
    rules: z.array(webhookRuleSchema).describe('It is called when any of them matches'),
    createdAt: isoDate,
  })
  .meta({ id: 'Webhook' });
export type Webhook = z.infer<typeof webhookSchema>;

const webhookFields = {
  name: z.string().trim().min(1).max(80),
  url: z.url({ protocol: /^https?$/ }).max(1000),
  active: z.boolean(),
  rules: z.array(webhookRuleInputSchema).max(20),
};
const secret = z.string().min(16).max(200);

export const webhookCreateSchema = z.object({
  ...webhookFields,
  active: webhookFields.active.default(true),
  secret: secret.optional().describe('HMAC secret. Generated when omitted'),
});
export type WebhookCreate = z.input<typeof webhookCreateSchema>;
export const webhookUpdateSchema = z.object({ ...webhookFields, secret }).partial();
export type WebhookUpdate = z.input<typeof webhookUpdateSchema>;

export const webhookSecretSchema = z
  .object({ secret: z.string().describe('Shown only once'), webhook: webhookSchema })
  .meta({ id: 'WebhookSecret' });
export type WebhookSecret = z.infer<typeof webhookSecretSchema>;

export const webhookConfigSchema = z
  .object({
    allowedHosts: z.array(z.string()).describe('host:port pairs that webhooks may call'),
    n8nUrl: z.string().nullable().describe('Base URL to suggest for new webhooks'),
  })
  .meta({ id: 'WebhookConfig' });
export type WebhookConfig = z.infer<typeof webhookConfigSchema>;

export const DELIVERY_STATUSES = ['pending', 'delivered', 'failed'] as const;
export const deliverySchema = z
  .object({
    id: z.uuid(),
    eventId: z.string().describe('Shared by every delivery and resend of the same event'),
    webhook: z.object({ id: z.uuid(), name: z.string() }),
    event: z.string(),
    task: z.string().nullable().describe('Task key, if the event is about one'),
    status: z.enum(DELIVERY_STATUSES).describe('failed: retries are exhausted'),
    attempts: z.number().int(),
    nextAttemptAt: isoDate.nullable(),
    responseStatus: z.number().int().nullable(),
    error: z.string().nullable(),
    durationMs: z.number().int().nullable(),
    createdAt: isoDate,
    deliveredAt: isoDate.nullable(),
  })
  .meta({ id: 'Delivery' });
export type Delivery = z.infer<typeof deliverySchema>;

export const deliveryDetailSchema = deliverySchema
  .extend({
    payload: z.unknown(),
    responseBody: z.string().nullable().describe('First 2000 characters'),
  })
  .meta({ id: 'DeliveryDetail' });
export type DeliveryDetail = z.infer<typeof deliveryDetailSchema>;

export const deliveryQuerySchema = z.object({
  webhook: z.uuid().optional(),
  status: z.enum(DELIVERY_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  before: isoDate.optional().describe('Only deliveries created before this date'),
});
