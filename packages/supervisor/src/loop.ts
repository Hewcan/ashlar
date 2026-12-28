import { setTimeout as delay } from 'node:timers/promises';
import { cleanupIfDue } from './cleanup.ts';
import { ConfigError } from './config.ts';
import { messageOf } from './log.ts';
import type { Deps } from './deps.ts';
import { step } from './run-task.ts';

const MAX_WAIT_MS = 15 * 60_000;

/** One thing at a time, forever: the nightly cleanup never overlaps with a task. */
export async function loop(deps: Deps): Promise<void> {
  const { config, log, signal } = deps;
  let identified = false;
  let failures = 0;
  while (!signal.aborted) {
    let wait = config.pollMs;
    try {
      if (!identified) {
        await checkIdentity(deps);
        identified = true;
      }
      await cleanupIfDue(deps);
      if (await step(deps)) wait = 0;
      failures = 0;
    } catch (error) {
      if (error instanceof ConfigError) throw error;
      wait = Math.min(config.pollMs * 2 ** failures++, MAX_WAIT_MS);
      log('error', 'step_failed', { reason: messageOf(error), retrySeconds: wait / 1000 });
    }
    if (wait) await delay(wait, undefined, { signal }).catch(() => {});
  }
}

/** With another agent's key, the supervisor would work on tasks that are not its own. */
async function checkIdentity({ api, config, log }: Deps): Promise<void> {
  const { agent } = await api.whoami();
  if (agent !== config.agent) {
    throw new ConfigError(
      `ASHLAR_API_KEY belongs to "${agent ?? 'no agent'}", not to "${config.agent}"`,
    );
  }
  log('info', 'connected', { agent });
}
