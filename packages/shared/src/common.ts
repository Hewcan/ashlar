import { z } from 'zod';

export const problemSchema = z
  .object({
    type: z.string(),
    title: z.string(),
    status: z.number().int(),
    code: z.string().describe('Stable machine-readable error code'),
    detail: z.string().optional(),
    errors: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
    holder: z.string().optional().describe('Current assignee, when a claim is rejected'),
  })
  .meta({ id: 'Problem' });
export type Problem = z.infer<typeof problemSchema>;

export const isoDate = z.iso.datetime({ offset: true });

export const actorSchema = z
  .object({
    type: z.enum(['user', 'agent', 'api_key', 'system']),
    name: z.string(),
  })
  .meta({ id: 'Actor' });
export type Actor = z.infer<typeof actorSchema>;

export const okSchema = z.object({ ok: z.literal(true) });
