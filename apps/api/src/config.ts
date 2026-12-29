import { z } from 'zod';

const list = z
  .string()
  .default('')
  .transform((value) =>
    value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  );

const optional = z
  .string()
  .optional()
  .transform((value) => value || undefined);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.string().default('info'),
  DATABASE_URL: z.string().min(1),
  HOST: z.string().default('0.0.0.0'),
  WEB_PORT: z.coerce.number().int().default(3000),
  AGENT_PORT: z.coerce.number().int().default(3001),
  PUBLIC_URL: z.url().default('http://localhost:5173'),
  APP_SECRET: z.string().min(32, 'APP_SECRET must have at least 32 characters'),
  ADMIN_USERNAME: z.string().min(1).default('admin'),
  ADMIN_PASSWORD: optional.pipe(z.string().min(12).optional()),
  TRUST_PROXY: list,
  /** Requests allowed per minute and client address. */
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(1200),
  WEB_DIST: optional,
  /** Hosts that webhooks may call, as `host` or `host:port`. */
  WEBHOOK_ALLOWED_HOSTS: list,
  /** Internal address of n8n. Always allowed, and suggested for new webhooks. */
  N8N_URL: optional.pipe(z.url().optional()),
  /** Address of the agents port as seen from n8n. Included in every payload. */
  INTERNAL_API_URL: z.url().default('http://ashlar-api:3001'),
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid configuration:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}
