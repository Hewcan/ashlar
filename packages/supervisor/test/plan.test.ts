import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { step } from '../src/run-task.ts';
import { setup, sh, statusOf } from './fixtures.ts';

const say = (result: string) =>
  `console.log(${JSON.stringify(JSON.stringify({ type: 'result', result }))});`;

function planning(script = say('1. Tocar README.md')) {
  const t = setup();
  t.deps.config.planLabel = 'plan';
  t.agent.script = script;
  const task = t.server.addTask('WEB-1', 'Añadir búsqueda', { labels: [{ name: 'Plan' }] });
  return { ...t, task, worktree: join(t.store.worktrees, 'WEB-1') };
}

describe('a task with the plan label', () => {
  it('gets a comment with the plan, and nothing else', async () => {
    const t = planning();
    await step(t.deps);
    expect(t.agent.options).toEqual([{ readOnly: true }]);
    expect(t.agent.prompts[0]).toContain('SOLO LECTURA');
    expect(t.task).toMatchObject({
      status: { category: 'blocked' },
      assignee: { slug: 'claude-code' },
      branch: null,
      prUrl: null,
    });
    expect(t.server.comments).toHaveLength(1);
    expect(t.server.comments[0]!.body).toMatch(/^\*\*Plan de Claude Code:\*\*\n\n1\. Tocar/);
    expect(t.server.comments[0]!.body).toContain('quita la etiqueta `plan`');
    expect(t.pullRequests).toEqual([]);
    expect(t.remoteBranches()).toEqual(['main']);
    expect(existsSync(t.worktree)).toBe(false);
    expect(sh(t.repo, 'branch', '--list', 'agent/*')).toBe('');
    expect(t.store.load()).toBeNull();
  });

  it('is implemented with the plan and the comments when the label is removed', async () => {
    const t = planning();
    await step(t.deps);
    t.server.comments.push({
      key: 'WEB-1',
      body: 'Sin tocar el README',
      author: { type: 'user', name: 'Yo' },
    });
    Object.assign(t.task, { labels: [], status: statusOf('todo'), title: 'Otro título' });
    t.agent.script = `require('fs').writeFileSync('new.txt', 'x')`;
    await step(t.deps);
    expect(t.agent.options[1]).toEqual({});
    expect(t.agent.prompts[1]).toContain('Sigue el plan aprobado');
    expect(t.agent.prompts[1]).toContain('1. Tocar README.md');
    expect(t.agent.prompts[1]).toContain('Sin tocar el README');
    expect(t.task.status.category).toBe('review');
  });

  it('is implemented as usual if plans are off', async () => {
    const t = planning(`require('fs').writeFileSync('new.txt', 'x')`);
    t.deps.config.planLabel = undefined;
    await step(t.deps);
    expect(t.task.status.category).toBe('review');
  });

  it.each([
    [
      'a changed worktree',
      `require('fs').writeFileSync('a', '');${say('Plan')}`,
      'modificó el worktree',
    ],
    [
      'a commit',
      `require('child_process').execSync('git commit -q --allow-empty -m x');${say('Plan')}`,
      'modificó el worktree',
    ],
    ['an empty plan', say(''), 'sin escribir un plan'],
    ['an error', 'process.exit(2)', 'código 2'],
  ])('is blocked without a plan after %s', async (_name, script, reason) => {
    const t = planning(script);
    await step(t.deps);
    expect(t.task.status.category).toBe('blocked');
    expect(t.server.comments).toHaveLength(1);
    expect(t.server.comments[0]!.body).toContain(reason);
    expect(t.server.comments[0]!.body).not.toContain('Plan de');
    expect(t.remoteBranches()).toEqual(['main']);
  });

  it('is blocked with an explanation if the CLI cannot be read-only', async () => {
    const t = planning();
    t.deps.config.cli = 'hermes';
    await step(t.deps);
    expect(t.task.status.category).toBe('blocked');
    expect(t.server.comments[0]!.body).toContain('solo lectura');
    expect(t.agent.prompts).toEqual([]);
  });

  it('keeps the unpublished work of an earlier attempt', async () => {
    const t = planning(`require('fs').writeFileSync('half.txt', 'x'); process.exit(1)`);
    t.task.labels = [];
    await step(t.deps);
    Object.assign(t.task, { labels: [{ name: 'plan' }], status: statusOf('todo') });
    t.agent.script = say('Terminar half.txt');
    await step(t.deps);
    expect(t.server.comments.at(-1)!.body).toContain('Terminar half.txt');
    expect(existsSync(join(t.worktree, 'half.txt'))).toBe(true);
  });

  it.each([
    ['the comment', /POST .*comments/],
    ['the move', /^PATCH/],
  ])('is published once if %s fails and the service restarts', async (_name, match) => {
    const t = planning();
    t.server.failures = [{ match, status: 503 }];
    await expect(step(t.deps)).rejects.toThrow();
    expect(t.store.load()?.phase).toBe('planned');
    t.server.failures = [];
    await step(t.deps);
    expect(t.server.comments).toHaveLength(1);
    expect(t.agent.prompts).toHaveLength(1);
    expect(t.task.status.category).toBe('blocked');
  });
});
