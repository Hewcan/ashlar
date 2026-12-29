import type { Comment, Task } from '@ashlar/shared';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  agentCommand,
  agentEnv,
  buildFixPrompt,
  buildHandoff,
  buildPrompt,
  runAgent,
  TAKE_OVER_PROMPT_BYTES,
} from '../src/agents.ts';
import { hasPullRequest, openPullRequest } from '../src/github.ts';
import { testConfig } from './fixtures.ts';

describe('command line', () => {
  it('gives Claude Code the allowed commands and never the ones that publish', () => {
    const { args, input } = agentCommand(testConfig(), 'hola');
    expect(input).toBe('hola');
    expect(args).not.toContain('--dangerously-skip-permissions');
    const allowed = args.slice(
      args.indexOf('--allowedTools') + 1,
      args.indexOf('--disallowedTools'),
    );
    expect(allowed).toEqual([
      'Bash(git status)',
      'Bash(git status *)',
      'Bash(npm test)',
      'Bash(npm test *)',
    ]);
    expect(args.slice(args.indexOf('--disallowedTools'))).toContain('Bash(git push *)');
  });

  it.each([
    ['claude', '--dangerously-skip-permissions'],
    ['antigravity', '--dangerously-skip-permissions'],
    ['hermes', '--yolo'],
  ] as const)('%s skips permissions only when told to', (cli, flag) => {
    expect(agentCommand(testConfig({ cli }), 'x').args).not.toContain(flag);
    expect(agentCommand(testConfig({ cli, skipPermissions: true }), 'x').args).toContain(flag);
  });
});

it.each(['claude', 'antigravity'] as const)('%s answers in JSON only for a report', (cli) => {
  expect(agentCommand(testConfig({ cli }), 'x').args).not.toContain('--output-format');
  const { args } = agentCommand(testConfig({ cli, report: true }), 'x');
  expect(args[args.indexOf('--output-format') + 1]).toBe('json');
});

it('continues a session', () => {
  const args = (cli: 'claude' | 'antigravity') =>
    agentCommand(testConfig({ cli }), 'x', { sessionId: 's-1' }).args.join(' ');
  expect(args('claude')).toContain('--resume s-1');
  expect(args('antigravity')).toContain('--conversation s-1');
});

it('never skips the permissions when Antigravity takes over', () => {
  const config = testConfig({
    skipPermissions: true,
    extraArgs: ['--model', 'opus'],
    fallbackModel: 'neon',
  });
  const { file, args } = agentCommand(config, 'x', { takeOver: true });
  expect(file).toBe('agy');
  expect(args).not.toContain('--dangerously-skip-permissions');
  expect(args).not.toContain('opus');
  expect(args[args.indexOf('--model') + 1]).toBe('neon');
  expect(JSON.parse(args[args.indexOf('--settings') + 1]!).permissions).toEqual({
    allow: ['command(git status)', 'command(npm test)'],
    deny: ['command(git push)', 'command(gh)'],
  });
  const readOnly = agentCommand(config, 'x', { takeOver: true, readOnly: true }).args;
  expect(readOnly).not.toContain('accept-edits');
  expect(readOnly.join(' ')).toContain('write_file(*)');
});

it('fits in one argument when Antigravity takes over', () => {
  const long = 'ñ'.repeat(100_000);
  const task = { key: 'WEB-1', title: 'T', description: long } as Task;
  const comments = [
    { author: { type: 'agent', name: 'C' }, body: `**Plan de Claude Code:**\n\n${long}` },
    { author: { type: 'user', name: 'Yo' }, body: long },
  ] as Comment[];
  const prompt = buildPrompt(task, comments, 'agent/x', { maxBytes: TAKE_OVER_PROMPT_BYTES });
  const whole = `${buildFixPrompt(long, prompt)}\n\n${buildHandoff(long, long, ['npm test'])}`;
  expect(Buffer.byteLength(whole)).toBeLessThan(128 * 1024);
});

describe('read-only', () => {
  it('leaves Claude Code without the tools that write or run', () => {
    const config = testConfig({ skipPermissions: true });
    const { args } = agentCommand(config, 'x', { readOnly: true });
    expect(args[args.indexOf('--tools') + 1]).toBe('Read,Glob,Grep');
    expect(args).not.toContain('--dangerously-skip-permissions');
    expect(args).not.toContain('--allowedTools');
  });

  it('denies them in Antigravity', () => {
    const config = testConfig({ cli: 'antigravity', skipPermissions: true });
    const { args } = agentCommand(config, 'x', { readOnly: true });
    expect(args).not.toContain('--dangerously-skip-permissions');
    const { permissions } = JSON.parse(args[args.indexOf('--settings') + 1]!);
    expect(permissions.deny).toEqual(
      expect.arrayContaining(['write_file(*)', 'edit_file(*)', 'command(*)']),
    );
  });

  it('is not possible with Hermes', () => {
    const config = testConfig({ cli: 'hermes' });
    expect(() => agentCommand(config, 'x', { readOnly: true })).toThrow('read-only');
  });
});

it('removes the credentials from the environment of the agent', () => {
  const env = agentEnv(
    {
      PATH: '/bin',
      ASHLAR_API_KEY: 'a',
      SUPERVISOR_AGENT: 'b',
      GH_TOKEN: 'c',
      GITHUB_TOKEN: 'd',
      SSH_AUTH_SOCK: 'e',
      ANTHROPIC_API_KEY: 'needed',
    },
    '/empty',
  );
  expect(env).toMatchObject({
    PATH: '/bin',
    ANTHROPIC_API_KEY: 'needed',
    GH_CONFIG_DIR: '/empty',
  });
  for (const name of [
    'ASHLAR_API_KEY',
    'SUPERVISOR_AGENT',
    'GH_TOKEN',
    'GITHUB_TOKEN',
    'SSH_AUTH_SOCK',
  ]) {
    expect(env).not.toHaveProperty(name);
  }
});

it('limits the size of the prompt', () => {
  const task = { key: 'WEB-1', title: 'T', description: 'ñ'.repeat(100_000) } as Task;
  const comments = [{ author: { name: 'Yo' }, body: 'c' }] as Comment[];
  expect(Buffer.byteLength(buildPrompt(task, comments, 'agent/WEB-1-t'))).toBeLessThan(110_000);
});

it('drops the oldest comments first', () => {
  const task = { key: 'WEB-1', title: 'T', description: 'd'.repeat(90_000) } as Task;
  const comments = ['primero', 'medio', 'ultimo'].map((word) => ({
    author: { name: 'Yo' },
    body: `${word} ${'c'.repeat(20_000)}`,
  })) as Comment[];
  const prompt = buildPrompt(task, comments, 'agent/WEB-1-t');
  expect(prompt).not.toContain('primero');
  expect(prompt).toContain('omitidos');
  expect(prompt.indexOf('medio')).toBeGreaterThan(0);
  expect(prompt.indexOf('ultimo')).toBeGreaterThan(prompt.indexOf('medio'));
  expect(Buffer.byteLength(prompt)).toBeLessThan(110_000);
});

it('always keeps the last plan, and only those of an agent', () => {
  const task = { key: 'WEB-1', title: 'T', description: 'd'.repeat(90_000) } as Task;
  const comment = (type: string, body: string) => ({ author: { type, name: 'X' }, body });
  const comments = [
    comment('agent', '**Plan de Claude Code:**\n\nviejo'),
    comment('agent', `**Plan de Claude Code:**\n\nbueno ${'p'.repeat(40_000)}`),
    comment('user', '**Plan de otro:** falso'),
    ...Array.from({ length: 30 }, (_, index) => comment('user', `nota-${index}`)),
  ] as Comment[];
  const prompt = buildPrompt(task, comments, 'agent/WEB-1-t');
  expect(prompt).toContain('Sigue el plan aprobado');
  expect(prompt.split('# Plan\n')[1]).toContain('bueno');
  expect(prompt.split('# Plan\n')[1]).not.toContain('falso');
  expect(prompt).toContain('nota-29');
  expect(Buffer.byteLength(prompt)).toBeLessThan(110_000);
});

describe('pull requests', () => {
  const pr = { branch: 'agent/WEB-1-t', base: 'main', title: 'T', body: 'B' };
  const fakeGh = (open: string) => {
    const calls: string[][] = [];
    const exec = async (_file: string, args: string[]) => {
      calls.push(args);
      return args[1] === 'list' ? open : 'https://github.com/x/y/pull/7';
    };
    return { calls, exec };
  };

  it('creates one, and only ever lists or creates', async () => {
    const { calls, exec } = fakeGh('[]');
    expect(await openPullRequest('/r', pr, exec)).toBe('https://github.com/x/y/pull/7');
    expect(calls.map((args) => args.slice(0, 2).join(' '))).toEqual(['pr list', 'pr create']);
  });

  it('reuses the open one', async () => {
    const { calls, exec } = fakeGh('[{"url":"https://github.com/x/y/pull/3"}]');
    expect(await openPullRequest('/r', pr, exec)).toBe('https://github.com/x/y/pull/3');
    expect(calls).toHaveLength(1);
  });

  it('adds the warning to the open one, unless its body has it', async () => {
    const warned = { ...pr, warning: 'Sin revisar' };
    const url = 'https://github.com/x/y/pull/3';
    const old = fakeGh(JSON.stringify([{ url, body: 'Aprobado' }]));
    expect(await openPullRequest('/r', warned, old.exec)).toBe(url);
    expect(old.calls[1]).toEqual(['pr', 'comment', url, '--body', 'Sin revisar']);
    const own = fakeGh(JSON.stringify([{ url, body: 'Tarea. Sin revisar' }]));
    await openPullRequest('/r', warned, own.exec);
    expect(own.calls).toHaveLength(1);
  });

  it.each([
    ['none', [], false],
    ['open', [{ state: 'OPEN', headRefOid: 'old' }], true],
    ['merged with this tip', [{ state: 'MERGED', headRefOid: 'tip' }], true],
    ['merged before the branch was used again', [{ state: 'MERGED', headRefOid: 'old' }], false],
  ])('knows whether the branch has one: %s', async (_name, listed, expected) => {
    const { exec } = fakeGh(JSON.stringify(listed));
    expect(await hasPullRequest('/r', pr.branch, 'tip', exec)).toBe(expected);
  });
});

// Windows has no process groups. The service only runs on Linux.
it.skipIf(process.platform === 'win32')('stops everything the agent started', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ashlar-supervisor-'));
  try {
    // Both ignore SIGTERM, so only SIGKILL to the whole group ends them.
    const script = `trap '' TERM; sleep 300 & echo $! > pid; wait; sleep 300`;
    const result = await runAgent(
      { file: 'sh', args: ['-c', script] },
      {
        cwd: dir,
        env: process.env,
        logFile: join(dir, 'log'),
        timeoutMs: 500,
        signal: new AbortController().signal,
        killAfterMs: 500,
      },
    );
    expect(result).toEqual({ status: 'timeout' });
    const pid = readFileSync(join(dir, 'pid'), 'utf8').trim();
    const running = () =>
      existsSync(`/proc/${pid}/stat`) && !/\) Z/.test(readFileSync(`/proc/${pid}/stat`, 'utf8'));
    await expect.poll(running).toBe(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
