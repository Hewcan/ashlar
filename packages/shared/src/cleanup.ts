import { z } from 'zod';
import { actorSchema, isoDate } from './common.ts';
import { mergeStatusSchema } from './tasks.ts';

export const CLEANUP_ACTIONS = ['delete', 'verify', 'report_only'] as const;
export const cleanupItemSchema = z
  .object({
    task: z.string().describe('Task key'),
    title: z.string(),
    board: z.string().describe('Board key'),
    agent: z.string().nullable(),
    repoPath: z.string().nullable(),
    remoteUrl: z.string().nullable(),
    defaultBranch: z.string(),
    branch: z.string(),
    prUrl: z.string().nullable(),
    mergeStatus: mergeStatusSchema,
    action: z
      .enum(CLEANUP_ACTIONS)
      .describe(
        'delete: go ahead. verify: delete it only after checking that it is merged. ' +
          'report_only: do not delete it',
      ),
    reason: z
      .enum([
        'merged',
        'unknown_merge',
        'unmerged',
        'unmerged_allowed',
        'default_branch',
        'invalid_branch',
        'in_use',
      ])
      .describe('Why that action was chosen'),
    doneAt: isoDate,
  })
  .meta({ id: 'CleanupItem' });
export type CleanupItem = z.infer<typeof cleanupItemSchema>;

export const CLEANUP_OUTCOMES = ['deleted', 'not_found', 'skipped', 'failed'] as const;
const outcome = z.enum(CLEANUP_OUTCOMES);
export type CleanupOutcome = z.infer<typeof outcome>;

export const cleanupResultInputSchema = z.object({
  branch: z.string().describe('Branch that was processed. It must be the current one of the task'),
  local: outcome,
  remote: outcome,
  reason: z.string().trim().max(1000).optional().describe('Why it was skipped or failed'),
  mergeStatus: mergeStatusSchema.optional().describe('What the check found out, if there was one'),
});
export type CleanupResultInput = z.input<typeof cleanupResultInputSchema>;

export const cleanupResultSchema = z
  .object({
    id: z.uuid(),
    task: z.string(),
    branch: z.string(),
    local: outcome,
    remote: outcome,
    reason: z.string().nullable(),
    actor: actorSchema,
    createdAt: isoDate,
  })
  .meta({ id: 'CleanupResult' });
export type CleanupResult = z.infer<typeof cleanupResultSchema>;
