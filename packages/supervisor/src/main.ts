import { AshlarClient } from '@ashlar/mcp';
import { agentCommand } from './agents.ts';
import { Api } from './api.ts';
import { ConfigError, loadConfig } from './config.ts';
import { hasPullRequest, openPullRequest } from './github.ts';
import { consoleLog as log, messageOf } from './log.ts';
import { loop } from './loop.ts';
import { reviewCommand } from './review.ts';
import { Store } from './state.ts';

// The systemd unit does not restart on this code: only a person can fix the configuration.
const EX_CONFIG = 78;

const stop = new AbortController();
for (const name of ['SIGTERM', 'SIGINT'] as const) process.on(name, () => stop.abort());

try {
  const config = loadConfig(process.env);
  const { agent, cli, skipPermissions, allowedCommands } = config;
  log('info', 'started', { agent, cli, skipPermissions, allowedCommands });
  if (config.review && cli === 'antigravity') {
    log('warn', 'no_independent_review', { detail: 'Antigravity does not review its own work' });
  }
  if (config.fallback && cli !== 'claude') {
    log('warn', 'fallback_ignored', { detail: 'Only for SUPERVISOR_CLI=claude' });
  }
  if (skipPermissions) {
    log('warn', 'permissions_skipped', { detail: 'The agent can run any command as this user' });
  } else if (cli !== 'claude') {
    log('warn', 'allowed_commands_not_enforced', {
      detail: `Set the allowed commands in the configuration of ${cli}: see the README`,
    });
  }
  await loop({
    config,
    api: new Api(new AshlarClient(config.url, config.apiKey)),
    store: new Store(config.dataDir),
    log,
    signal: stop.signal,
    reviewCommand: (message) => reviewCommand(config, message),
    command: (prompt, options) => agentCommand(config, prompt, options),
    hasPullRequest,
    openPullRequest,
  });
  log('info', 'stopped');
} catch (error) {
  log('error', 'fatal', { reason: messageOf(error) });
  process.exitCode = error instanceof ConfigError ? EX_CONFIG : 1;
}
