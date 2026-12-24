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
  WEB_DIST: optional,
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid configuration:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}
