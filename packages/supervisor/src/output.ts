import { z } from 'zod';
import type { AgentCli } from './config.ts';
import { redact } from './log.ts';

export const CLI_NAMES: Record<AgentCli, string> = {
  claude: 'Claude Code',
  antigravity: 'Antigravity',
  hermes: 'Hermes',
};

export interface AgentOutput {
  /** Final answer of the agent. Empty if it gave none. */
  answer: string;
  sessionId?: string;
  /** The CLI reported a failure, whatever its exit code was. */
  error?: string;
  /** The failure is that the account has no quota left. */
  quota?: boolean;
  /** The failure is that the session of the CLI is missing or expired. */
  auth?: boolean;
}

const claudeSchema = z.object({
  type: z.literal('result'),
  result: z.string().default(''),
  is_error: z.boolean().default(false),
  session_id: z.string().optional(),
  api_error_status: z.number().nullish(),
});

const antigravitySchema = z.object({
  status: z.string(),
  response: z.string().default(''),
  error: z.string().default(''),
  conversation_id: z.string().optional(),
  denied_actions: z.array(z.object({ action: z.string() })).default([]),
});

// A bare 401 or 429 can be the line of a stack trace: Antigravity needs the words around it.
const QUOTA: Record<AgentCli, RegExp> = {
  claude:
    /hit your [\w\s'’-]{0,40}limit|(usage|session|weekly|5-hour|spend) limit reached|out of (extra )?usage|credit balance is too low/i,
  antigravity:
    /RESOURCE_EXHAUSTED|QUOTA_EXCEEDED|quota (reached|exceeded|exhausted)|\b(http(\/[\d.]+)?|status|code|error)[\s:="'(]{1,4}429\b|\b429 too many/i,
  hermes: /Error code: 429|insufficient_quota/i,
};

const AUTH: Record<AgentCli, RegExp> = {
  claude:
    /run \/login|not logged in|login expired|failed to authenticate|oauth (token|session) (revoked|(has )?expired)|invalid api key|API Error: 401/i,
  antigravity:
    /UNAUTHENTICATED|not (logged|signed) in|agy login|authentication (required|failed)|(log|sign) in again|invalid_grant|\b(http(\/[\d.]+)?|status|code|error)[\s:="'(]{1,4}401\b|\b401 unauthorized/i,
  hermes: /Error code: 401|invalid_api_key/i,
};

/** Only for messages of the CLI itself: a task can talk about quotas too. */
export const isQuotaMessage = (cli: AgentCli, text: string) => QUOTA[cli].test(text);
export const isAuthMessage = (cli: AgentCli, text: string) => AUTH[cli].test(text);

export const noQuota = (cli: AgentCli) => `${CLI_NAMES[cli]} se ha quedado sin cuota.`;
export const noSession = (cli: AgentCli) =>
  `${CLI_NAMES[cli]} no tiene una sesión válida: iníciala de nuevo en la VM.`;

/** Reads the standard output of an agent. What is not the expected JSON is kept as plain text. */
export function parseOutput(cli: AgentCli, stdout: string): AgentOutput {
  const plain = { answer: stdout.trim() };
  if (cli === 'hermes') return plain;
  let json: unknown;
  try {
    json = JSON.parse(stdout);
  } catch {
    return plain;
  }

  if (cli === 'claude') {
    // With --verbose it is the list of all the messages, and the result is the last one.
    const { data } = claudeSchema.safeParse(Array.isArray(json) ? json.at(-1) : json);
    if (!data) return plain;
    return {
      answer: data.result.trim(),
      sessionId: data.session_id,
      ...(data.is_error && {
        error: 'El agente informó de un error.',
        quota: data.api_error_status === 429 || isQuotaMessage(cli, data.result),
        auth: data.api_error_status === 401 || isAuthMessage(cli, data.result),
      }),
    };
  }

  const { data } = antigravitySchema.safeParse(json);
  if (!data) return plain;
  const output = { answer: data.response.trim(), sessionId: data.conversation_id || undefined };
  if (data.status !== 'SUCCESS') {
    const detail = redact(data.error || data.status).slice(0, 1000);
    const message = `${data.error} ${data.status}`;
    return {
      ...output,
      error: `El agente informó de un error: ${detail}`,
      quota: isQuotaMessage(cli, message),
      auth: isAuthMessage(cli, message),
    };
  }
  // It stops at the first action it may not take, and still reports a success.
  if (!output.answer && data.denied_actions.length) {
    const actions = [...new Set(data.denied_actions.map(({ action }) => action))].join(', ');
    return { ...output, error: `El agente se detuvo por una acción no autorizada: ${actions}.` };
  }
  return output;
}

const MAX_ANSWER = 20_000;
/** A plan is of little use with a hole in it. The API accepts comments of 50,000 characters. */
const MAX_PLAN = 45_000;
const MAX_ENDING = 5_000;

/** First words of every plan, to find it later among the comments. */
export const PLAN_TITLE = '**Plan de ';

/** Section of a comment with the answer. Null without one. */
export function formatAnswer(cli: AgentCli, answer: string): string | null {
  const text = clean(answer, MAX_ANSWER);
  return text && `**Respuesta de ${CLI_NAMES[cli]}:**\n\n${text}`;
}

export function formatPlan(cli: AgentCli, answer: string, label: string): string | null {
  const text = clean(answer, MAX_PLAN);
  if (!text) return null;
  const next = `Para implementarlo, quita la etiqueta \`${label}\` y mueve la tarea a «Por hacer».`;
  return `${PLAN_TITLE}${CLI_NAMES[cli]}:**\n\n${text}\n\n---\n\n${next}`;
}

/** Keeps the ending of a long text: questions go there. Null if there is nothing left. */
export function clean(answer: string, max: number): string | null {
  // The database rejects NUL characters, and terminal colors are noise.
  // oxlint-disable-next-line no-control-regex
  let text = redact(answer.replace(/\x1b\[[\d;?]*[A-Za-z]/g, '').replace(/\0/g, '')).trim();
  if (!text) return null;
  if (text.length > max) {
    const start = text.slice(0, max - MAX_ENDING);
    text = `${start}\n\n[Texto recortado]\n\n${text.slice(-MAX_ENDING)}`;
  }
  return text;
}
