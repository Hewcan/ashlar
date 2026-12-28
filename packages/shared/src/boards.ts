import { z } from 'zod';
import { isoDate } from './common.ts';

export const STATUS_CATEGORIES = [
  'backlog',
  'blocked',
  'todo',
  'in_progress',
  'review',
  'done',
] as const;
export const statusCategorySchema = z.enum(STATUS_CATEGORIES);
export type StatusCategory = z.infer<typeof statusCategorySchema>;

export const DEFAULT_STATUSES: { name: string; category: StatusCategory; color: string }[] = [
  { name: 'Backlog', category: 'backlog', color: '#8A8378' },
  { name: 'Bloqueado', category: 'blocked', color: '#A3302A' },
  { name: 'Por hacer', category: 'todo', color: '#C99A2E' },
  { name: 'En curso', category: 'in_progress', color: '#C2562B' },
  { name: 'Por revisar', category: 'review', color: '#7D5A7B' },
  { name: 'Finalizado', category: 'done', color: '#5E7F5A' },
];

const name = z.string().trim().min(1).max(80);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a #RRGGBB color');

export const agentSchema = z
  .object({ id: z.uuid(), slug: z.string(), name: z.string() })
  .meta({ id: 'Agent' });
export type Agent = z.infer<typeof agentSchema>;
export const agentCreateSchema = z.object({
  slug: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{0,39}$/)
    .refine((slug) => slug !== 'user', 'Reserved'),
  name,
});

export const statusSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    category: statusCategorySchema,
    color: z.string(),
    position: z.number().int(),
  })
  .meta({ id: 'Status' });
export type Status = z.infer<typeof statusSchema>;
export const statusCreateSchema = z.object({ name, category: statusCategorySchema, color });
export const statusUpdateSchema = statusCreateSchema.partial();
export const statusOrderSchema = z.object({
  ids: z.array(z.uuid()).min(1).describe('Every status of the board, in the new order'),
});
export const statusDeleteSchema = z.object({
  moveTo: z.uuid().optional().describe('Status that receives the tasks. Required if there are any'),
});

export const labelSchema = z
  .object({ id: z.uuid(), name: z.string(), color: z.string() })
  .meta({ id: 'Label' });
export type Label = z.infer<typeof labelSchema>;
export const labelCreateSchema = z.object({ name: z.string().trim().min(1).max(40), color });
export const labelUpdateSchema = labelCreateSchema.partial();

const timezone = z.string().refine((value) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}, 'Unknown time zone');

const BRANCH_NAME =
  /^(?![-/.]|refs\/|(?:@|HEAD)$)(?!.*(?:\.\.|\/\/|\/\.|@\{|\.lock(?:\/|$)))[^\s~^:?*[\\\p{Cc}]+(?<![./])$/u;
export const isBranchName = (value: string) => BRANCH_NAME.test(value);

// A refinement keeps the pattern out of the MCP tool schemas: not every client supports \p{Cc}.
export const branchNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(250)
  .refine(isBranchName, 'Invalid git branch name. Use the short name, without refs/heads/')
  .describe('Short git branch name, without refs/heads/');

export const SPRINT_CARRYOVERS = ['next_sprint', 'backlog'] as const;

const localTime = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM')
  .describe('In the time zone of the board');

const boardSettings = {
  name,
  description: z.string().max(2000),
  agent: z.string().nullable().describe('Slug of the agent that works on this board, or null'),
  repoPath: z.string().trim().max(500).nullable().describe('Path on the agents VM'),
  remoteUrl: z.string().trim().max(500).nullable(),
  defaultBranch: branchNameSchema,
  branchTemplate: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .refine((value) => value.includes('{key}') || value.includes('{number}'), 'Include {key}')
    .describe('Placeholders: {key}, {slug}, {board}, {number}'),
  timezone,
  sprintsEnabled: z.boolean(),
  sprintCarryover: z
    .enum(SPRINT_CARRYOVERS)
    .describe('Where unfinished tasks go when a sprint closes'),
  sprintStartDay: z.number().int().min(1).max(7).describe('ISO weekday: 1 is Monday'),
  sprintStartTime: localTime,
  cleanupEnabled: z.boolean().describe('Propose branches of finished tasks for deletion'),
  cleanupAfterDays: z.number().int().min(0).max(3650).describe('Days since the task was finished'),
  cleanupDeleteUnmerged: z
    .boolean()
    .describe('Dangerous: also delete branches that are not merged'),
  cleanupTime: localTime.describe('Time of the daily task.cleanup_due event'),
};

export const boardKeySchema = z
  .string()
  .regex(/^[A-Z][A-Z0-9]{1,9}$/, 'Use 2 to 10 capital letters or digits');

export const boardCreateSchema = z.object({
  key: boardKeySchema,
  name: boardSettings.name,
  description: boardSettings.description.default(''),
  agent: boardSettings.agent.default(null),
  repoPath: boardSettings.repoPath.default(null),
  remoteUrl: boardSettings.remoteUrl.default(null),
  defaultBranch: boardSettings.defaultBranch.default('main'),
  branchTemplate: boardSettings.branchTemplate.default('task/{key}-{slug}'),
  timezone: boardSettings.timezone.default('Atlantic/Canary'),
  sprintsEnabled: boardSettings.sprintsEnabled.default(true),
  sprintCarryover: boardSettings.sprintCarryover.default('next_sprint'),
  sprintStartDay: boardSettings.sprintStartDay.default(1),
  sprintStartTime: boardSettings.sprintStartTime.default('00:00'),
  cleanupEnabled: boardSettings.cleanupEnabled.default(true),
  cleanupAfterDays: boardSettings.cleanupAfterDays.default(14),
  cleanupDeleteUnmerged: boardSettings.cleanupDeleteUnmerged.default(false),
  cleanupTime: boardSettings.cleanupTime.default('03:00'),
});
export type BoardCreate = z.input<typeof boardCreateSchema>;
export const boardUpdateSchema = z.object({ ...boardSettings, archived: z.boolean() }).partial();
export type BoardUpdate = z.input<typeof boardUpdateSchema>;

export const boardSummarySchema = z
  .object({
    id: z.uuid(),
    key: z.string(),
    name: z.string(),
    description: z.string(),
    agent: agentSchema.nullable(),
    repoPath: z.string().nullable(),
    remoteUrl: z.string().nullable(),
    defaultBranch: z.string(),
    branchTemplate: z.string(),
    timezone: z.string(),
    sprintsEnabled: z.boolean(),
    sprintCarryover: z.enum(SPRINT_CARRYOVERS),
    sprintStartDay: z.number().int(),
    sprintStartTime: z.string(),
    cleanupEnabled: z.boolean(),
    cleanupAfterDays: z.number().int(),
    cleanupDeleteUnmerged: z.boolean(),
    cleanupTime: z.string(),
    archived: z.boolean(),
    openTasks: z.number().int(),
    createdAt: isoDate,
  })
  .meta({ id: 'BoardSummary' });
export type BoardSummary = z.infer<typeof boardSummarySchema>;

export const boardSchema = boardSummarySchema
  .extend({ statuses: z.array(statusSchema), labels: z.array(labelSchema) })
  .meta({ id: 'Board' });
export type Board = z.infer<typeof boardSchema>;
