import { z } from 'zod';
import { agentSchema } from './boards.ts';
import { actorSchema, isoDate } from './common.ts';

export const SCOPES = ['read', 'write', 'admin'] as const;
export const scopeSchema = z.enum(SCOPES);
export type Scope = z.infer<typeof scopeSchema>;

const boardScopes = z.array(
  z.object({ board: z.string().describe('Board key'), scope: scopeSchema }),
);

export const apiKeySchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    prefix: z.string().describe('First characters, to recognise the key'),
    agent: agentSchema.nullable(),
    allBoards: scopeSchema.nullable(),
    boards: boardScopes,
    expiresAt: isoDate.nullable(),
    lastUsedAt: isoDate.nullable(),
    lastUsedIp: z.string().nullable(),
    revokedAt: isoDate.nullable(),
    createdAt: isoDate,
  })
  .meta({ id: 'ApiKey' });
export type ApiKey = z.infer<typeof apiKeySchema>;

const fields = {
  name: z.string().trim().min(1).max(80),
  agent: z.string().nullable().describe('Agent slug: its changes are signed as that agent'),
  allBoards: scopeSchema.nullable().describe('Permission on every board, including future ones'),
  boards: boardScopes.max(200).describe('Permission per board. Takes precedence over allBoards'),
  expiresAt: isoDate.nullable(),
};

export const apiKeyCreateSchema = z
  .object({
    name: fields.name,
    agent: fields.agent.default(null),
    allBoards: fields.allBoards.default(null),
    boards: fields.boards.default([]),
    expiresAt: fields.expiresAt.default(null),
  })
  .refine((key) => key.allBoards || key.boards.length > 0, 'Grant access to at least one board');
export type ApiKeyCreate = z.input<typeof apiKeyCreateSchema>;
export const apiKeyUpdateSchema = z.object(fields).partial();
export type ApiKeyUpdate = z.input<typeof apiKeyUpdateSchema>;
export const apiKeyRotateSchema = z.object({
  graceHours: z
    .number()
    .int()
    .min(0)
    .max(168)
    .default(0)
    .describe('Hours during which the previous key keeps working'),
});

export const apiKeySecretSchema = z
  .object({ secret: z.string().describe('Shown only once'), apiKey: apiKeySchema })
  .meta({ id: 'ApiKeySecret' });
export type ApiKeySecret = z.infer<typeof apiKeySecretSchema>;

export const identitySchema = z
  .object({
    actor: actorSchema,
    agent: z.string().nullable().describe('Agent slug used when claiming tasks'),
    allBoards: scopeSchema.nullable(),
    boards: boardScopes,
  })
  .meta({ id: 'Identity' });
export type Identity = z.infer<typeof identitySchema>;

export const auditEntrySchema = z
  .object({
    id: z.uuid(),
    at: isoDate,
    actor: actorSchema.nullable(),
    ip: z.string().nullable(),
    action: z.string(),
    target: z.string().nullable(),
    fields: z.array(z.string()).describe('Names of the submitted fields, never their values'),
    status: z.number().int().describe('HTTP status of the response'),
  })
  .meta({ id: 'AuditEntry' });
export type AuditEntry = z.infer<typeof auditEntrySchema>;
export const auditQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  before: isoDate.optional().describe('Only entries older than this date'),
});
