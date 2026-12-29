import { sql } from 'drizzle-orm';
import type { Actor, CleanupOutcome, SprintSummary, WebhookEvent } from '@ashlar/shared';
import {
  type AnyPgColumn,
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const id = () => uuid('id').primaryKey().defaultRandom();
const at = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => at('created_at').notNull().defaultNow();

/** Single-row table: the check on `singleton` keeps the app single-user. */
export const admin = pgTable(
  'admin',
  {
    singleton: boolean('singleton').primaryKey().default(true),
    username: text('username').notNull(),
    passwordHash: text('password_hash').notNull(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [check('admin_singleton', sql`${t.singleton}`)],
);

export const sessions = pgTable('sessions', {
  tokenHash: text('token_hash').primaryKey(),
  createdAt: createdAt(),
  expiresAt: at('expires_at').notNull(),
  ip: text('ip'),
  userAgent: text('user_agent'),
});

export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
});

export const workerHeartbeats = pgTable('worker_heartbeats', {
  name: text('name').primaryKey(),
  beatAt: at('beat_at').notNull(),
  pid: integer('pid'),
});

export const statusCategory = pgEnum('status_category', [
  'backlog',
  'blocked',
  'todo',
  'in_progress',
  'review',
  'done',
]);
/** Declared from lowest to highest: PostgreSQL sorts enums in this order. */
export const taskPriority = pgEnum('task_priority', ['low', 'medium', 'high', 'urgent']);
export const mergeStatus = pgEnum('merge_status', ['unknown', 'merged', 'unmerged']);
export const activityAction = pgEnum('activity_action', [
  'created',
  'updated',
  'moved',
  'commented',
  'claimed',
  'released',
  'branch_cleaned',
  'deleted',
  'restored',
]);

/** Fractional index. Byte order is required, whatever the database locale is. */
const rank = customType<{ data: string }>({ dataType: () => 'text COLLATE "C"' });
const actor = (name: string) => jsonb(name).$type<Actor>().notNull();
const ci = (column: AnyPgColumn) => sql`lower(${column})`;

export const agents = pgTable('agents', {
  id: id(),
  slug: text('slug').notNull().unique('agents_slug_unique'),
  name: text('name').notNull(),
  createdAt: createdAt(),
});

export const sprintCarryover = pgEnum('sprint_carryover', ['next_sprint', 'backlog']);

export const boards = pgTable('boards', {
  id: id(),
  key: text('key').notNull().unique('boards_key_unique'),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  lastTaskNumber: integer('last_task_number').notNull().default(0),
  agentId: uuid('agent_id').references(() => agents.id, { onDelete: 'set null' }),
  repoPath: text('repo_path'),
  remoteUrl: text('remote_url'),
  defaultBranch: text('default_branch').notNull(),
  branchTemplate: text('branch_template').notNull(),
  timezone: text('timezone').notNull(),
  sprintsEnabled: boolean('sprints_enabled').notNull().default(true),
  sprintCarryover: sprintCarryover('sprint_carryover').notNull().default('next_sprint'),
  sprintStartDay: integer('sprint_start_day').notNull().default(1),
  sprintStartTime: text('sprint_start_time').notNull().default('00:00'),
  cleanupEnabled: boolean('cleanup_enabled').notNull().default(true),
  cleanupAfterDays: integer('cleanup_after_days').notNull().default(14),
  cleanupDeleteUnmerged: boolean('cleanup_delete_unmerged').notNull().default(false),
  cleanupTime: text('cleanup_time').notNull().default('03:00'),
  /** Local date of the last daily cleanup check. */
  cleanupCheckedOn: date('cleanup_checked_on'),
  archivedAt: at('archived_at'),
  createdAt: createdAt(),
});

const boardId = () =>
  uuid('board_id')
    .notNull()
    .references(() => boards.id, { onDelete: 'cascade' });

export const statuses = pgTable(
  'statuses',
  {
    id: id(),
    boardId: boardId(),
    name: text('name').notNull(),
    category: statusCategory('category').notNull(),
    color: text('color').notNull(),
    position: integer('position').notNull(),
  },
  (t) => [uniqueIndex('statuses_board_name_unique').on(t.boardId, ci(t.name))],
);

export const labels = pgTable(
  'labels',
  { id: id(), boardId: boardId(), name: text('name').notNull(), color: text('color').notNull() },
  (t) => [uniqueIndex('labels_board_name_unique').on(t.boardId, ci(t.name))],
);

export const sprintStatus = pgEnum('sprint_status', ['planned', 'active', 'closed']);

/** The partial indexes make a second active or planned sprint impossible, even under races. */
export const sprints = pgTable(
  'sprints',
  {
    id: id(),
    boardId: boardId(),
    name: text('name').notNull(),
    status: sprintStatus('status').notNull(),
    startsAt: at('starts_at').notNull(),
    endsAt: at('ends_at').notNull(),
    closedAt: at('closed_at'),
    /** Snapshot taken when closing, before unfinished tasks leave. */
    summary: jsonb('summary').$type<Omit<SprintSummary, 'sprint'>>(),
  },
  (t) => [
    unique('sprints_board_start_unique').on(t.boardId, t.startsAt),
    uniqueIndex('sprints_one_active')
      .on(t.boardId)
      .where(sql`${t.status} = 'active'`),
    uniqueIndex('sprints_one_planned')
      .on(t.boardId)
      .where(sql`${t.status} = 'planned'`),
  ],
);

export const tasks = pgTable(
  'tasks',
  {
    id: id(),
    boardId: boardId(),
    number: integer('number').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    statusId: uuid('status_id')
      .notNull()
      .references(() => statuses.id),
    sprintId: uuid('sprint_id').references(() => sprints.id, { onDelete: 'set null' }),
    priority: taskPriority('priority').notNull(),
    assignedToUser: boolean('assigned_to_user').notNull().default(false),
    agentId: uuid('agent_id').references(() => agents.id, { onDelete: 'set null' }),
    estimate: real('estimate'),
    rank: rank('rank').notNull(),
    branch: text('branch'),
    prUrl: text('pr_url'),
    mergeStatus: mergeStatus('merge_status').notNull().default('unknown'),
    version: integer('version').notNull().default(1),
    createdBy: actor('created_by'),
    createdAt: createdAt(),
    updatedAt: at('updated_at').notNull().defaultNow(),
    startedAt: at('started_at'),
    doneAt: at('done_at'),
    /** In the trash. It keeps its status, sprint and rank, so board upkeep still applies to it. */
    deletedAt: at('deleted_at'),
  },
  (t) => [
    unique('tasks_board_number_unique').on(t.boardId, t.number),
    unique('tasks_board_rank_unique').on(t.boardId, t.rank),
    index('tasks_status_idx').on(t.statusId),
    index('tasks_sprint_idx').on(t.sprintId),
    check('tasks_single_assignee', sql`not (${t.assignedToUser} and ${t.agentId} is not null)`),
  ],
);

const taskId = () =>
  uuid('task_id')
    .notNull()
    .references(() => tasks.id, { onDelete: 'cascade' });

export const taskLabels = pgTable(
  'task_labels',
  {
    taskId: taskId(),
    labelId: uuid('label_id')
      .notNull()
      .references(() => labels.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.taskId, t.labelId] }),
    index('task_labels_label_idx').on(t.labelId),
  ],
);

export const comments = pgTable(
  'comments',
  {
    id: id(),
    taskId: taskId(),
    author: actor('author'),
    body: text('body').notNull(),
    createdAt: createdAt(),
    updatedAt: at('updated_at'),
  },
  (t) => [index('comments_task_idx').on(t.taskId, t.createdAt)],
);

export interface Change {
  field: string;
  from?: unknown;
  to?: unknown;
}

export const activity = pgTable(
  'activity',
  {
    id: id(),
    taskId: taskId(),
    actor: actor('actor'),
    action: activityAction('action').notNull(),
    changes: jsonb('changes').$type<Change[]>().notNull(),
    createdAt: at('created_at')
      .notNull()
      .default(sql`clock_timestamp()`),
  },
  (t) => [index('activity_task_idx').on(t.taskId, t.createdAt)],
);

export const accessScope = pgEnum('access_scope', ['read', 'write', 'admin']);

export const apiKeys = pgTable(
  'api_keys',
  {
    id: id(),
    name: text('name').notNull(),
    prefix: text('prefix').notNull(),
    hash: text('hash').notNull().unique('api_keys_hash_unique'),
    /** After a rotation with a grace period, the old key keeps working for a while. */
    previousHash: text('previous_hash').unique('api_keys_previous_hash_unique'),
    previousExpiresAt: at('previous_expires_at'),
    agentId: uuid('agent_id').references(() => agents.id),
    allBoards: accessScope('all_boards'),
    expiresAt: at('expires_at'),
    lastUsedAt: at('last_used_at'),
    lastUsedIp: text('last_used_ip'),
    revokedAt: at('revoked_at'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('api_keys_active_name_unique')
      .on(ci(t.name))
      .where(sql`${t.revokedAt} is null`),
  ],
);

export const apiKeyBoards = pgTable(
  'api_key_boards',
  {
    apiKeyId: uuid('api_key_id')
      .notNull()
      .references(() => apiKeys.id, { onDelete: 'cascade' }),
    boardId: boardId(),
    scope: accessScope('scope').notNull(),
  },
  (t) => [primaryKey({ columns: [t.apiKeyId, t.boardId] })],
);

export const auditLog = pgTable(
  'audit_log',
  {
    id: id(),
    at: at('at').notNull().defaultNow(),
    actor: jsonb('actor').$type<Actor>(),
    ip: text('ip'),
    action: text('action').notNull(),
    target: text('target'),
    fields: jsonb('fields').$type<string[]>().notNull(),
    status: integer('status').notNull(),
  },
  (t) => [index('audit_log_at_idx').on(t.at)],
);

export const webhooks = pgTable(
  'webhooks',
  {
    id: id(),
    boardId: boardId(),
    name: text('name').notNull(),
    url: text('url').notNull(),
    /** Encrypted, not hashed: it is needed to sign every delivery. */
    secret: text('secret').notNull(),
    active: boolean('active').notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index('webhooks_board_idx').on(t.boardId)],
);

const webhookId = () =>
  uuid('webhook_id')
    .notNull()
    .references(() => webhooks.id, { onDelete: 'cascade' });

/**
 * Deleting something a rule refers to deletes the rule: clearing the condition instead would
 * silently make the rule match more than the user asked for.
 */
export const webhookRules = pgTable(
  'webhook_rules',
  {
    id: id(),
    webhookId: webhookId(),
    event: text('event').$type<WebhookEvent>().notNull(),
    fromStatusId: uuid('from_status_id').references(() => statuses.id, { onDelete: 'cascade' }),
    toStatusId: uuid('to_status_id').references(() => statuses.id, { onDelete: 'cascade' }),
    labelId: uuid('label_id').references(() => labels.id, { onDelete: 'cascade' }),
    assignee: text('assignee'),
    ignoreApiKeyId: uuid('ignore_api_key_id').references(() => apiKeys.id, {
      onDelete: 'set null',
    }),
    position: integer('position').notNull(),
  },
  (t) => [index('webhook_rules_webhook_idx').on(t.webhookId)],
);

export const deliveryStatus = pgEnum('delivery_status', ['pending', 'delivered', 'failed']);

/** Outbox: rows are written in the same transaction as the change they announce. */
export const webhookDeliveries = pgTable(
  'webhook_deliveries',
  {
    id: id(),
    webhookId: webhookId(),
    boardId: boardId(),
    eventId: text('event_id').notNull(),
    event: text('event').notNull(),
    taskKey: text('task_key'),
    /** Exact text that is signed and sent. */
    body: text('body').notNull(),
    status: deliveryStatus('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: at('next_attempt_at').defaultNow(),
    responseStatus: integer('response_status'),
    responseBody: text('response_body'),
    error: text('error'),
    durationMs: integer('duration_ms'),
    createdAt: at('created_at')
      .notNull()
      .default(sql`clock_timestamp()`),
    deliveredAt: at('delivered_at'),
  },
  (t) => [
    index('webhook_deliveries_due_idx')
      .on(t.nextAttemptAt)
      .where(sql`${t.status} = 'pending'`),
    index('webhook_deliveries_board_idx').on(t.boardId, t.createdAt),
  ],
);

export const branchCleanups = pgTable(
  'branch_cleanups',
  {
    id: id(),
    taskId: taskId(),
    branch: text('branch').notNull(),
    local: text('local').$type<CleanupOutcome>().notNull(),
    remote: text('remote').$type<CleanupOutcome>().notNull(),
    reason: text('reason'),
    actor: actor('actor'),
    createdAt: createdAt(),
  },
  (t) => [index('branch_cleanups_task_idx').on(t.taskId, t.createdAt)],
);

export const pushSubscriptions = pgTable('push_subscriptions', {
  endpoint: text('endpoint').primaryKey(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  createdAt: createdAt(),
});

/** Outbox of push notifications. The worker deletes each row when it sends it. */
export const notifications = pgTable('notifications', {
  id: id(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  url: text('url').notNull(),
  createdAt: createdAt(),
});
