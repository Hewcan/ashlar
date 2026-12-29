import { z } from 'zod';
import { branchNameSchema, labelSchema, statusCategorySchema, statusSchema } from './boards.ts';
import { actorSchema, isoDate } from './common.ts';
import { sprintSchema } from './sprints.ts';

export const PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export const prioritySchema = z.enum(PRIORITIES);
export type Priority = z.infer<typeof prioritySchema>;

export const MERGE_STATUSES = ['unknown', 'merged', 'unmerged'] as const;
export const mergeStatusSchema = z.enum(MERGE_STATUSES);
export type MergeStatus = z.infer<typeof mergeStatusSchema>;

export const taskKeySchema = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9]{1,9}-\d{1,9}$/, 'Expected a key such as WEB-12')
  .transform((key) => key.toUpperCase());

export const assigneeSchema = z
  .object({
    type: z.enum(['user', 'agent']),
    slug: z.string().describe('"user" for the person, otherwise the agent slug'),
    name: z.string(),
  })
  .meta({ id: 'Assignee' });
export type Assignee = z.infer<typeof assigneeSchema>;

/** Task without its description: what lists and boards need. */
export const taskSummarySchema = z
  .object({
    id: z.uuid(),
    key: z.string(),
    board: z.string().describe('Board key'),
    title: z.string(),
    status: statusSchema.omit({ position: true }),
    priority: prioritySchema,
    labels: z.array(labelSchema),
    assignee: assigneeSchema.nullable(),
    estimate: z.number().nullable(),
    branch: z.string().nullable(),
    prUrl: z.string().nullable(),
    mergeStatus: mergeStatusSchema,
    sprint: sprintSchema.pick({ id: true, name: true, status: true }).nullable(),
    commentCount: z.number().int(),
    rank: z.string().describe('Manual order: compare as plain strings'),
    version: z.number().int().describe('Send it back when updating to detect concurrent edits'),
    createdAt: isoDate,
    updatedAt: isoDate,
    startedAt: isoDate.nullable(),
    doneAt: isoDate.nullable(),
  })
  .meta({ id: 'TaskSummary' });
export type TaskSummary = z.infer<typeof taskSummarySchema>;

export const taskSchema = taskSummarySchema
  .extend({
    description: z.string().describe('Markdown'),
    suggestedBranch: z.string().describe('Branch name built from the board template'),
    createdBy: actorSchema,
  })
  .meta({ id: 'Task' });
export type Task = z.infer<typeof taskSchema>;

const statusRef = z.string().min(1).max(80).describe('Status id or name (case-insensitive)');
const sprintRef = z
  .string()
  .nullable()
  .describe(
    '"active", "next", the id of an open sprint, or null for the backlog. A task leaves the ' +
      'backlog status when it enters a sprint, and returns to it when it leaves',
  );
const httpUrl = z.url({ protocol: /^https?$/ }).max(500);

const editable = {
  title: z.string().trim().min(1).max(250),
  description: z.string().max(100_000),
  priority: prioritySchema,
  labels: z
    .array(z.string().trim().min(1).max(40))
    .max(20)
    .describe('Label names. Unknown ones are created'),
  assignee: z.string().max(40).nullable().describe('"user", an agent slug, or null'),
  estimate: z.number().min(0).max(999).nullable(),
  branch: branchNameSchema.nullable(),
  prUrl: httpUrl.nullable(),
  mergeStatus: mergeStatusSchema,
};

export const taskCreateSchema = z.object({
  board: z.string().describe('Board key'),
  title: editable.title,
  description: editable.description.default(''),
  status: statusRef.optional().describe('Id or name. Defaults to the first status of the board'),
  priority: editable.priority.default('medium'),
  labels: editable.labels.default([]),
  assignee: editable.assignee.default(null),
  estimate: editable.estimate.default(null),
  sprint: sprintRef.optional(),
});
export type TaskCreate = z.input<typeof taskCreateSchema>;

export const taskUpdateSchema = z
  .object({ ...editable, status: statusRef, sprint: sprintRef, version: z.number().int() })
  .partial();
export type TaskUpdate = z.input<typeof taskUpdateSchema>;

export const taskMoveSchema = z
  .object({
    status: statusRef.optional(),
    sprint: sprintRef.optional(),
    before: taskKeySchema.optional().describe('Place it right above this task'),
    after: taskKeySchema.optional().describe('Place it right below this task'),
  })
  .refine((move) => !(move.before && move.after), 'Use either before or after');
export type TaskMove = z.input<typeof taskMoveSchema>;

export const taskBranchSchema = z
  .object({
    branch: branchNameSchema.nullable(),
    prUrl: httpUrl.nullable(),
    mergeStatus: mergeStatusSchema,
  })
  .partial();

const csv = <T extends z.ZodType<unknown, string>>(item: T) =>
  z
    .string()
    .transform((value) =>
      value
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean),
    )
    .pipe(z.array(item));

export const TASK_SORTS = [
  'rank',
  'key',
  'title',
  'priority',
  'status',
  'createdAt',
  'updatedAt',
] as const;

export const taskQuerySchema = z.object({
  board: z.string().optional().describe('Board key'),
  status: csv(z.string()).optional().describe('Comma-separated status ids or names'),
  category: csv(statusCategorySchema).optional().describe('Comma-separated status categories'),
  priority: csv(prioritySchema).optional().describe('Comma-separated priorities'),
  label: csv(z.string()).optional().describe('Comma-separated label names (any of them)'),
  assignee: z.string().optional().describe('"user", an agent slug, or "none"'),
  sprint: z.string().optional().describe('"active", "next", "none" or a sprint id'),
  q: z.string().max(200).optional().describe('Text in the key, title or description'),
  deleted: z.stringbool().default(false).describe('true: only the tasks in the trash'),
  sort: z.enum(TASK_SORTS).default('rank'),
  order: z.enum(['asc', 'desc']).default('asc'),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  cursor: z.string().optional().describe('nextCursor of the previous page'),
});
export type TaskQuery = z.input<typeof taskQuerySchema>;

export const taskPageSchema = z.object({
  items: z.array(taskSummarySchema),
  total: z.number().int(),
  nextCursor: z.string().nullable(),
});
export type TaskPage = z.infer<typeof taskPageSchema>;

export const commentSchema = z
  .object({
    id: z.uuid(),
    author: actorSchema,
    body: z.string().describe('Markdown'),
    createdAt: isoDate,
    updatedAt: isoDate.nullable(),
  })
  .meta({ id: 'Comment' });
export type Comment = z.infer<typeof commentSchema>;
export const commentInputSchema = z.object({ body: z.string().trim().min(1).max(50_000) });

export const ACTIVITY_ACTIONS = [
  'created',
  'updated',
  'moved',
  'commented',
  'claimed',
  'released',
  'branch_cleaned',
  'deleted',
  'restored',
] as const;
export const activitySchema = z
  .object({
    id: z.uuid(),
    action: z.enum(ACTIVITY_ACTIONS),
    actor: actorSchema,
    changes: z
      .array(
        z.object({
          field: z.string(),
          from: z.unknown().describe('Readable previous value'),
          to: z.unknown().describe('Readable new value'),
        }),
      )
      .describe('For the description only the field name is recorded'),
    createdAt: isoDate,
  })
  .meta({ id: 'Activity' });
export type Activity = z.infer<typeof activitySchema>;
