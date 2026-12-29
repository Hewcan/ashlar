import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config.ts';

const base = {
  ASHLAR_URL: 'https://api.homelab.internal:8443',
  ASHLAR_API_KEY: 'ash_x',
  SUPERVISOR_AGENT: 'claude-code',
  SUPERVISOR_CLI: 'claude',
};
const load = (changes: NodeJS.ProcessEnv = {}) => loadConfig({ ...base, ...changes });

describe('configuration', () => {
  it('is restrictive by default', () => {
    expect(load({ SUPERVISOR_ALLOWED_COMMANDS: '' })).toMatchObject({
      skipPermissions: false,
      report: false,
      review: false,
      fallback: false,
      quotaWaitMs: 3_600_000,
      reviewRounds: 2,
      reviewMaxParts: 5,
      reviewTimeoutMs: 600_000,
      allowedCommands: ['git status', 'git diff', 'git log', 'git add', 'git commit'],
      timeoutMs: 3_600_000,
      bin: 'claude',
    });
  });

  it('accepts project commands', () => {
    const { allowedCommands } = load({
      SUPERVISOR_ALLOWED_COMMANDS: 'npm test, npm run e2e:local',
    });
    expect(allowedCommands).toEqual(['npm test', 'npm run e2e:local']);
  });

  it.each([
    'git push',
    'git push origin main',
    '/usr/bin/git push',
    'git',
    'git -C /x push',
    'gh',
    'gh pr merge',
    'npm test && git push',
    'npm test)',
    '*',
  ])('rejects the command "%s"', (command) => {
    expect(() => load({ SUPERVISOR_ALLOWED_COMMANDS: command })).toThrow(ConfigError);
  });

  it.each([
    [{ ASHLAR_URL: 'http://10.0.0.5:3001' }, 'https'],
    [{ NODE_TLS_REJECT_UNAUTHORIZED: '0' }, 'TLS'],
    [{ NODE_EXTRA_CA_CERTS: '/does/not/exist.crt' }, 'NODE_EXTRA_CA_CERTS'],
    [{ ASHLAR_API_KEY: '' }, 'ASHLAR_API_KEY'],
    [{ SUPERVISOR_CLI: 'other' }, 'SUPERVISOR_CLI'],
  ])('rejects %o', (changes, message) => {
    expect(() => load(changes)).toThrow(message);
  });
});
