import { z } from 'zod';
import { statusCategorySchema } from './boards.ts';
import { isoDate } from './common.ts';

export const SPRINT_STATUSES = ['planned', 'active', 'closed'] as const;
export const sprintSchema = z
  .object({
    id: z.uuid(),
    name: z.string().describe('Built from the ISO week, such as "Sprint 2026-W52"'),
    status: z.enum(SPRINT_STATUSES),
    startsAt: isoDate,
    endsAt: isoDate,
    closedAt: isoDate.nullable(),
  })
  .meta({ id: 'Sprint' });
export type Sprint = z.infer<typeof sprintSchema>;

const sprintTaskSchema = z.object({
  key: z.string(),
  title: z.string(),
  status: z.string(),
  category: statusCategorySchema,
  assignee: z.string().nullable(),
  estimate: z.number().nullable(),
});

export const sprintSummarySchema = z
  .object({
    sprint: sprintSchema,
    total: z.number().int(),
    completed: z.number().int(),
    totalPoints: z.number(),
    completedPoints: z.number(),
    tasks: z
      .array(sprintTaskSchema)
      .describe('For a closed sprint, as they were at the moment of closing'),
  })
  .meta({ id: 'SprintSummary' });
export type SprintSummary = z.infer<typeof sprintSummarySchema>;
