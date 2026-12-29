import { accessSync, constants } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { z } from 'zod';

export const AGENT_CLIS = ['claude', 'antigravity', 'hermes'] as const;
export type AgentCli = (typeof AGENT_CLIS)[number];
const DEFAULT_BINS: Record<AgentCli, string> = {
  claude: 'claude',
  antigravity: 'agy',
  hermes: 'hermes',
};

/** Local git only: publishing is the supervisor's job. */
const DEFAULT_COMMANDS = 'git status,git diff,git log,git add,git commit';

/** Plain words only, so that a prefix cannot smuggle shell syntax or break a permission rule. */
const PLAIN_COMMAND = /^[\w./:@=+-]+( [\w./:@=+-]+)*$/;

function commandProblem(command: string): string | undefined {
  if (!PLAIN_COMMAND.test(command)) return 'use plain words, without shell syntax';
  const [program, subcommand] = command.split(' ');
  const name = program!.split('/').at(-1);
  if (name === 'gh') return 'only the supervisor uses gh';
  if (name === 'git' && (!subcommand || subcommand.startsWith('-'))) {
    return 'name a git subcommand, such as "git status"';
  }
  if (name === 'git' && subcommand === 'push') return 'only the supervisor pushes';
  return undefined;
}

const list = (value: string, separator: RegExp | string) =>
  value
    .split(separator)
    .map((part) => part.trim())
    .filter(Boolean);

const minutes = (fallback: number, max: number) =>
  z.coerce.number().positive().max(max).default(fallback);

const envSchema = z.object({
  ASHLAR_URL: z.url({ protocol: /^https$/, error: 'Use an https:// address' }),
  ASHLAR_API_KEY: z.string().min(1),
  SUPERVISOR_AGENT: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/, 'Use the agent slug'),
  SUPERVISOR_CLI: z.enum(AGENT_CLIS),
  SUPERVISOR_CLI_BIN: z.string().optional(),
  SUPERVISOR_CLI_ARGS: z.string().default(''),
  SUPERVISOR_SKIP_PERMISSIONS: z.enum(['true', 'false']).default('false'),
  SUPERVISOR_ALLOWED_COMMANDS: z
    .string()
    .default(DEFAULT_COMMANDS)
    .transform((value) => list(value, ','))
    .superRefine((commands, context) => {
      for (const command of commands) {
        const problem = commandProblem(command);
        if (problem) context.addIssue({ code: 'custom', message: `"${command}": ${problem}` });
      }
    }),
  SUPERVISOR_REPORT: z.enum(['true', 'false']).default('false'),
  SUPERVISOR_PLAN_LABEL: z.string().trim().max(40).optional(),
  SUPERVISOR_REVIEW: z.enum(['true', 'false']).default('false'),
  SUPERVISOR_REVIEW_ROUNDS: z.coerce.number().int().min(0).max(10).default(2),
  SUPERVISOR_REVIEW_MAX_PARTS: z.coerce.number().int().min(1).max(20).default(5),
  SUPERVISOR_REVIEW_TIMEOUT_MINUTES: minutes(10, 24 * 60),
  SUPERVISOR_REVIEW_MODEL: z.string().trim().optional(),
  SUPERVISOR_ANTIGRAVITY_BIN: z.string().default('agy'),
  SUPERVISOR_FALLBACK: z.enum(['true', 'false']).default('false'),
  SUPERVISOR_FALLBACK_MODEL: z.string().trim().optional(),
  SUPERVISOR_QUOTA_WAIT_MINUTES: minutes(60, 24 * 60),
  SUPERVISOR_POLL_SECONDS: z.coerce.number().int().min(5).max(3600).default(60),
  SUPERVISOR_TIMEOUT_MINUTES: minutes(60, 24 * 60),
  SUPERVISOR_CLEANUP_TIME: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM')
    .default('03:30'),
  SUPERVISOR_LOG_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(30),
  SUPERVISOR_DATA_DIR: z.string().refine(isAbsolute, 'Use an absolute path').optional(),
  NODE_EXTRA_CA_CERTS: z.string().optional(),
  NODE_TLS_REJECT_UNAUTHORIZED: z
    .string()
    .optional()
    .refine((value) => value !== '0', 'TLS verification cannot be turned off'),
});

export interface Config {
  url: string;
  apiKey: string;
  agent: string;
  cli: AgentCli;
  bin: string;
  extraArgs: string[];
  skipPermissions: boolean;
  allowedCommands: string[];
  /** Publish the final answer of the agent as a comment. */
  report: boolean;
  /** Tasks with this label only get a plan. Without it, there are no plans. */
  planLabel?: string;
  /** Antigravity must approve the work before it is published. */
  review: boolean;
  /** Corrections the agent can make before the task is blocked. */
  reviewRounds: number;
  /** A change that needs more parts than these is published without a review. */
  reviewMaxParts: number;
  reviewTimeoutMs: number;
  reviewModel?: string;
  antigravityBin: string;
  /** Antigravity goes on with the task when Claude Code runs out of quota. */
  fallback: boolean;
  fallbackModel?: string;
  /** First wait without quota or without a session. It doubles each time. */
  quotaWaitMs: number;
  pollMs: number;
  timeoutMs: number;
  cleanupTime: string;
  logRetentionDays: number;
  dataDir: string;
}

export class ConfigError extends Error {}

export function loadConfig(source: NodeJS.ProcessEnv): Config {
  // An empty line in the environment file means "use the default".
  const present = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ''));
  const parsed = envSchema.safeParse(present);
  if (!parsed.success) {
    const lines = parsed.error.issues.map(({ path, message }) => `${path.join('.')}: ${message}`);
    throw new ConfigError(`Invalid configuration\n  ${lines.join('\n  ')}`);
  }
  const env = parsed.data;
  if (env.NODE_EXTRA_CA_CERTS) {
    // Node only prints a warning when it cannot read the file, and then every request fails.
    try {
      accessSync(env.NODE_EXTRA_CA_CERTS, constants.R_OK);
    } catch {
      throw new ConfigError(`NODE_EXTRA_CA_CERTS: cannot read ${env.NODE_EXTRA_CA_CERTS}`);
    }
  }
  const stateHome = source.XDG_STATE_HOME || join(homedir(), '.local', 'state');
  return {
    url: env.ASHLAR_URL,
    apiKey: env.ASHLAR_API_KEY,
    agent: env.SUPERVISOR_AGENT,
    cli: env.SUPERVISOR_CLI,
    bin: env.SUPERVISOR_CLI_BIN ?? DEFAULT_BINS[env.SUPERVISOR_CLI],
    extraArgs: list(env.SUPERVISOR_CLI_ARGS, /\s+/),
    skipPermissions: env.SUPERVISOR_SKIP_PERMISSIONS === 'true',
    allowedCommands: env.SUPERVISOR_ALLOWED_COMMANDS,
    report: env.SUPERVISOR_REPORT === 'true',
    planLabel: env.SUPERVISOR_PLAN_LABEL,
    review: env.SUPERVISOR_REVIEW === 'true',
    reviewRounds: env.SUPERVISOR_REVIEW_ROUNDS,
    reviewMaxParts: env.SUPERVISOR_REVIEW_MAX_PARTS,
    reviewTimeoutMs: env.SUPERVISOR_REVIEW_TIMEOUT_MINUTES * 60_000,
    reviewModel: env.SUPERVISOR_REVIEW_MODEL,
    antigravityBin: env.SUPERVISOR_ANTIGRAVITY_BIN,
    fallback: env.SUPERVISOR_FALLBACK === 'true',
    fallbackModel: env.SUPERVISOR_FALLBACK_MODEL,
    quotaWaitMs: env.SUPERVISOR_QUOTA_WAIT_MINUTES * 60_000,
    pollMs: env.SUPERVISOR_POLL_SECONDS * 1000,
    timeoutMs: env.SUPERVISOR_TIMEOUT_MINUTES * 60_000,
    cleanupTime: env.SUPERVISOR_CLEANUP_TIME,
    logRetentionDays: env.SUPERVISOR_LOG_RETENTION_DAYS,
    dataDir: env.SUPERVISOR_DATA_DIR ?? join(stateHome, 'ashlar-supervisor', env.SUPERVISOR_AGENT),
  };
}
