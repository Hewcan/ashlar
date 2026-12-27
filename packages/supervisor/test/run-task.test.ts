import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AshlarClient } from '@ashlar/mcp';
import { fetchOrigin, pushBranch } from '../src/git.ts';
import { loop } from '../src/loop.ts';
import { step } from '../src/run-task.ts';
import type { TaskState } from '../src/state.ts';
import { setup, sh } from './fixtures.ts';

const BRANCH = 'agent/WEB-1-anadir-busqueda';

describe('a task', () => {
  it('goes from "to do" to review with its branch and pull request', async () => {
    const t = setup();
    const main = sh(t.remote, 'rev-parse', 'main');
    const task = t.server.addTask('WEB-1', 'Añadir búsqueda', { description: 'Con filtros' });
    expect(await step(t.deps)).toBe(true);

    expect(task).toMatchObject({
      status: { category: 'review' },
      branch: BRANCH,
      prUrl: 'https://github.com/x/y/pull/1',
    });
    expect(t.pullRequests).toMatchObject([{ branch: BRANCH, base: 'main' }]);
    expect(sh(t.remote, 'show', `${BRANCH}:new.txt`)).toBe('x');
    expect(sh(t.remote, 'rev-parse', 'main')).toBe(main);
    expect(t.agent.prompts[0]).toContain('Con filtros');
    expect(t.store.load()).toBeNull();
    expect(await step(t.deps)).toBe(false);
  });

  it('takes the most urgent one first', async () => {
    const t = setup();
    t.server.addTask('WEB-1', 'a');
    t.server.addTask('WEB-2', 'b', { priority: 'urgent' });
    await step(t.deps);
    expect(t.pullRequests[0]!.branch).toBe('agent/WEB-2-b');
  });

  it('tries the next one when it loses the claim', async () => {
    const t = setup();
    t.server.addTask('WEB-1', 'a');
    t.server.addTask('WEB-2', 'b');
    t.server.failures = [{ match: /WEB-1\/claim/, status: 409, code: 'already_claimed' }];
    await step(t.deps);
    expect(t.pullRequests.map(({ branch }) => branch)).toEqual(['agent/WEB-2-b']);
  });

  it('continues on the same branch after a review, even if the title changed', async () => {
    const t = setup();
    const task = t.server.addTask('WEB-1', 'Añadir búsqueda');
    await step(t.deps);
    // Someone adds a commit to the pull request and sends the task back.
    const other = join(t.dir, 'other');
    sh(t.dir, 'clone', '--quiet', '-b', BRANCH, t.remote, other);
    writeFileSync(join(other, 'review.txt'), 'r');
    sh(other, 'add', '.');
    sh(other, '-c', 'user.name=R', '-c', 'user.email=r@example.com', 'commit', '-qm', 'review');
    sh(other, 'push', '--quiet');
    Object.assign(task, { title: 'Otro', status: { name: 'todo', category: 'todo' } });
    t.agent.script = `require('fs').writeFileSync('second.txt', 'y')`;
    await step(t.deps);

    expect(task).toMatchObject({ branch: BRANCH, status: { category: 'review' } });
    const files = sh(t.remote, 'ls-tree', '--name-only', BRANCH).split('\n');
    expect(files).toEqual(expect.arrayContaining(['new.txt', 'review.txt', 'second.txt']));
  });
});

describe('failures give the task back, unassigned and with a comment', () => {
  it.each([
    ['no changes', ';', 'sin hacer cambios'],
    ['error', 'process.exit(3)', 'código 3'],
    [
      'another branch',
      `require('child_process').execSync('git checkout -q -b other')`,
      'refs/heads/other',
    ],
  ])('%s', async (_name, script, reason) => {
    const t = setup();
    const task = t.server.addTask('WEB-1', 'Añadir búsqueda');
    t.agent.script = script;
    await step(t.deps);
    expect(task).toMatchObject({ status: { category: 'todo' }, assignee: null });
    expect(t.server.comments).toHaveLength(1);
    expect(t.server.comments[0]!.body).toContain(reason);
    expect(t.pullRequests).toEqual([]);
    expect(t.remoteBranches()).toEqual(['main']);
    expect(existsSync(join(t.store.worktrees, 'WEB-1'))).toBe(true);
    expect(await step(t.deps)).toBe(false);
  });

  it('time limit', async () => {
    const t = setup();
    t.server.addTask('WEB-1', 'a');
    t.agent.script = 'setInterval(() => {}, 1000)';
    t.deps.config.timeoutMs = 300;
    await step(t.deps);
    expect(t.server.comments[0]!.body).toContain('tiempo máximo');
  });

  it('service stopped', async () => {
    const t = setup();
    const task = t.server.addTask('WEB-1', 'a');
    t.agent.script = 'setInterval(() => {}, 1000)';
    setTimeout(() => t.stop.abort(), 1500);
    await loop(t.deps);
    expect(task.assignee).toBeNull();
    expect(t.server.comments[0]!.body).toContain('se detuvo');
  });
});

describe('restarts and outages', () => {
  const pending = (t: ReturnType<typeof setup>, phase: TaskState['phase']): TaskState => ({
    phase,
    task: 'WEB-1',
    title: 'Añadir búsqueda',
    branch: BRANCH,
    base: 'main',
    repo: t.repo,
    worktree: join(t.store.worktrees, 'WEB-1'),
    attempts: 0,
  });

  it('runs a task whose claim was interrupted', async () => {
    const t = setup();
    const task = t.server.addTask('WEB-1', 'Añadir búsqueda');
    t.store.save(pending(t, 'claiming'));
    await step(t.deps);
    expect(task.status.category).toBe('review');
  });

  it('gives back a task whose agent was interrupted', async () => {
    const t = setup();
    const task = t.server.addTask('WEB-1', 'Añadir búsqueda');
    t.store.save(pending(t, 'running'));
    await step(t.deps);
    expect(task.assignee).toBeNull();
    expect(t.agent.prompts).toEqual([]);
  });

  it('finishes the publication without running the agent again', async () => {
    const t = setup();
    const task = t.server.addTask('WEB-1', 'Añadir búsqueda');
    t.server.failures = [{ match: /\/move/, status: 503 }];
    await expect(step(t.deps)).rejects.toThrow();
    expect(t.store.load()?.phase).toBe('publishing');
    t.server.failures = [];
    await step(t.deps);
    expect(task.status.category).toBe('review');
    expect(t.agent.prompts).toHaveLength(1);
  });

  it('gives up publishing after several attempts', async () => {
    const t = setup();
    const task = t.server.addTask('WEB-1', 'Añadir búsqueda');
    t.deps.openPullRequest = () => Promise.reject(new Error('gh: https://me:tok@github.com'));
    for (let attempt = 1; attempt < 5; attempt++) await expect(step(t.deps)).rejects.toThrow();
    await step(t.deps);
    expect(task.assignee).toBeNull();
    expect(t.server.comments[0]!.body).toContain('No se pudo publicar');
    expect(t.server.comments[0]!.body).not.toContain('tok@');
  });

  it('comments only once if the release has to be repeated', async () => {
    const t = setup();
    t.server.addTask('WEB-1', 'a');
    t.agent.script = 'process.exit(1)';
    t.server.failures = [{ match: /\/release/, status: 502 }];
    await expect(step(t.deps)).rejects.toThrow();
    t.server.failures = [];
    await step(t.deps);
    expect(t.server.comments).toHaveLength(1);
    expect(t.store.load()).toBeNull();
  });

  it('respects a person who took the task meanwhile', async () => {
    const t = setup();
    const task = t.server.addTask('WEB-1', 'Añadir búsqueda');
    const open = t.deps.openPullRequest;
    t.deps.openPullRequest = (repo, pr) => {
      task.assignee = { type: 'user', slug: 'user', name: 'Yo' };
      return open(repo, pr);
    };
    await step(t.deps);
    expect(task.status.category).toBe('in_progress');
    expect(t.store.load()).toBeNull();
  });

  it('keeps trying while the API is down', async () => {
    const t = setup();
    const task = t.server.addTask('WEB-1', 'a');
    t.server.offline = true;
    setTimeout(() => (t.server.offline = false), 100);
    const open = t.deps.openPullRequest;
    t.deps.openPullRequest = (repo, pr) => {
      setTimeout(() => t.stop.abort(), 500);
      return open(repo, pr);
    };
    await loop(t.deps);
    expect(task.status.category).toBe('review');
    expect(t.events.map(({ event }) => event)).toContain('step_failed');
  });

  it('refuses the key of another agent', async () => {
    const t = setup();
    t.deps.config.agent = 'hermes';
    await expect(loop(t.deps)).rejects.toThrow('belongs to "claude-code"');
  });
});

it('only pushes agent branches', async () => {
  const t = setup();
  await fetchOrigin(t.repo);
  for (const branch of ['main', 'agent/../main', 'task/WEB-1', 'agent/x:main']) {
    await expect(pushBranch(t.repo, branch)).rejects.toThrow('Refusing');
  }
});

it('says why the API cannot be reached', async () => {
  const client = new AshlarClient('https://x', 'k', () =>
    Promise.reject(new TypeError('fetch failed', { cause: new Error('self-signed certificate') })),
  );
  await expect(client.get('/x')).rejects.toThrow('fetch failed (self-signed certificate)');
});

it('exposes the status and the code of API errors', async () => {
  const client = new AshlarClient('https://x', 'k', async () =>
    Response.json({ code: 'already_claimed', title: 'Conflict' }, { status: 409 }),
  );
  await expect(client.get('/x')).rejects.toMatchObject({
    status: 409,
    code: 'already_claimed',
    message: 'already_claimed: Conflict',
  });
});
