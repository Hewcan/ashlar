import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AshlarClient } from '@ashlar/mcp';
import { fetchOrigin, pushBranch } from '../src/git.ts';
import { loop } from '../src/loop.ts';
import { step } from '../src/run-task.ts';
import type { TaskState } from '../src/state.ts';
import { setup, sh, statusOf } from './fixtures.ts';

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

  it('stays in progress, with a comment, if the board has no review status', async () => {
    const t = setup();
    const task = t.server.addTask('WEB-1', 'a');
    t.server.statuses = t.server.statuses.filter(({ category }) => category !== 'review');
    await step(t.deps);
    const prUrl = 'https://github.com/x/y/pull/1';
    expect(task).toMatchObject({
      status: { category: 'in_progress' },
      assignee: { slug: 'claude-code' },
      prUrl,
    });
    expect(t.server.comments).toHaveLength(1);
    expect(t.server.comments[0]!.body).toContain(prUrl);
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

describe('failures block the task, with a comment and still assigned', () => {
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
    expect(task).toMatchObject({
      status: { category: 'blocked' },
      assignee: { slug: 'claude-code' },
    });
    expect(t.server.calls).not.toContain('POST /tasks/WEB-1/release');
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
    expect(task.status.category).toBe('blocked');
    expect(t.server.comments[0]!.body).toContain('se detuvo');
  });
});

describe('forbidden files', () => {
  const run = (...commands: string[]) =>
    commands
      .map((command) => `require('child_process').execSync(${JSON.stringify(command)});`)
      .join('');
  const secret = `const fs = require('fs'); fs.writeFileSync('.env', 'CLAVE=valor-secreto');`;

  it.each([
    ['uncommitted', secret],
    ['committed', secret + run('git add .env', 'git commit -qm env')],
    [
      'deleted in a later commit',
      secret + run('git add .env', 'git commit -qm env', 'git rm -q .env', 'git commit -qm no'),
    ],
    ['renamed from an allowed one', run('git mv README.md .env', 'git commit -qm env')],
  ])('block the task: %s', async (_name, script) => {
    const t = setup();
    t.deps.config.report = true;
    const answer = JSON.stringify({ type: 'result', result: 'He puesto valor-secreto' });
    t.agent.script = `${script} console.log(${JSON.stringify(answer)})`;
    const task = t.server.addTask('WEB-1', 'Añadir búsqueda');
    await step(t.deps);
    expect(task.status.category).toBe('blocked');
    expect(t.server.comments).toHaveLength(1);
    expect(t.server.comments[0]!.body).toContain('- `.env`');
    expect(t.server.comments[0]!.body).not.toContain('valor-secreto');
    expect(t.remoteBranches()).toEqual(['main']);
    expect(t.pullRequests).toEqual([]);
  });

  it('are looked for again before pushing', async () => {
    const t = setup();
    const task = t.server.addTask('WEB-1', 'Añadir búsqueda');
    t.deps.openPullRequest = () => Promise.reject(new Error('gh'));
    await expect(step(t.deps)).rejects.toThrow();
    const worktree = join(t.store.worktrees, 'WEB-1');
    writeFileSync(join(worktree, 'server.key'), 'k');
    sh(worktree, 'add', '.');
    sh(worktree, 'commit', '-qm', 'key');
    const pushed = sh(t.remote, 'rev-parse', BRANCH);
    await step(t.deps);
    expect(task.status.category).toBe('blocked');
    expect(t.server.comments[0]!.body).toContain('server.key');
    expect(sh(t.remote, 'rev-parse', BRANCH)).toBe(pushed);
  });

  it('do not count if they come from the base, or if the task deletes them', async () => {
    const t = setup();
    const commit = (cwd: string, name: string, text: string) => {
      writeFileSync(join(cwd, name), text);
      sh(cwd, 'add', '.');
      sh(cwd, 'commit', '-qm', name);
    };
    commit(t.repo, '.env', 'old');
    commit(t.repo, '.mcp.json', '{}');
    sh(t.repo, 'push', '-q', 'origin', 'main');
    sh(t.repo, 'switch', '-qc', BRANCH);
    commit(t.repo, 'work.txt', 'w');
    sh(t.repo, 'switch', '-q', 'main');
    commit(t.repo, '.mcp.json', '{"changed":1}');
    sh(t.repo, 'push', '-q', 'origin', 'main');
    // The agent brings the base up to date and removes the .env.
    t.agent.script = run('git merge -q --no-edit main', 'git rm -q .env', 'git commit -qm clean');
    const task = t.server.addTask('WEB-1', 'Añadir búsqueda');
    await step(t.deps);
    expect(t.server.comments).toEqual([]);
    expect(task.status.category).toBe('review');
  });

  it('count if a merge commit sneaks them in', async () => {
    const t = setup();
    t.agent.script =
      `const fs = require('fs'); fs.writeFileSync('a', 'a');` +
      run('git add a', 'git commit -qm a', 'git switch -qc side HEAD~1') +
      `fs.writeFileSync('b', 'b');` +
      run('git add b', 'git commit -qm b', `git switch -q ${BRANCH}`) +
      run('git merge -q --no-commit side') +
      `fs.writeFileSync('.mcp.json', '{}');` +
      run('git add .mcp.json', 'git commit -qm merge', 'git rm -q .mcp.json', 'git commit -qm c');
    const task = t.server.addTask('WEB-1', 'Añadir búsqueda');
    await step(t.deps);
    expect(task.status.category).toBe('blocked');
    expect(t.server.comments[0]!.body).toContain('.mcp.json');
  });
});

describe('the answer of the agent', () => {
  const claude = (result: string, changes = {}) =>
    `console.log(${JSON.stringify(
      JSON.stringify({ type: 'result', is_error: false, result, session_id: 's-1', ...changes }),
    )});`;
  const work = `require('fs').writeFileSync('new.txt', 'x');`;
  function reporting(script: string) {
    const t = setup();
    t.deps.config.report = true;
    t.agent.script = script;
    return { ...t, task: t.server.addTask('WEB-1', 'Añadir búsqueda') };
  }

  it('is not published by default', async () => {
    const t = reporting(work + claude('Hecho'));
    t.deps.config.report = false;
    await step(t.deps);
    expect(t.server.comments).toEqual([]);
  });

  it('is a comment when it goes well, and stays in the log', async () => {
    const t = reporting(work + `console.error('aviso');` + claude('He añadido la búsqueda'));
    await step(t.deps);
    expect(t.task.status.category).toBe('review');
    expect(t.server.comments).toEqual([
      { key: 'WEB-1', body: '**Respuesta de Claude Code:**\n\nHe añadido la búsqueda' },
    ]);
    expect(t.events).toContainEqual(
      expect.objectContaining({ event: 'agent_session', session: 's-1' }),
    );
    const [name, ...others] = readdirSync(t.store.logs);
    expect(others).toEqual([]);
    const text = readFileSync(join(t.store.logs, name!), 'utf8');
    expect(text).toContain('aviso');
    expect(text).toContain('He añadido la búsqueda');
  });

  it.each([
    ['no changes', claude('¿Qué filtros quieres?'), 'sin hacer cambios'],
    ['exit code', `${claude('¿Qué filtros quieres?')} process.exitCode = 3`, 'código 3'],
    ['error in the JSON', work + claude('¿Qué filtros quieres?', { is_error: true }), 'un error'],
  ])('goes with the reason of the failure: %s', async (_name, script, reason) => {
    const t = reporting(script);
    await step(t.deps);
    expect(t.task.status.category).toBe('blocked');
    expect(t.server.comments).toHaveLength(1);
    expect(t.server.comments[0]!.body).toContain(reason);
    expect(t.server.comments[0]!.body).toContain('¿Qué filtros quieres?');
  });

  it('is published once although the publication is repeated', async () => {
    const t = reporting(work + claude('Hecho'));
    t.deps.openPullRequest = () => Promise.reject(new Error('gh'));
    for (let attempt = 1; attempt < 5; attempt++) await expect(step(t.deps)).rejects.toThrow();
    await step(t.deps);
    expect(t.task.status.category).toBe('blocked');
    expect(t.server.comments.filter(({ body }) => body.includes('Hecho'))).toHaveLength(1);
  });

  it('does not hide that the service stopped before starting the agent', async () => {
    const t = reporting(work);
    const command = t.deps.command;
    t.deps.command = (prompt) => {
      t.stop.abort();
      return command(prompt);
    };
    await step(t.deps);
    expect(t.server.comments[0]!.body).toContain('se detuvo');
  });

  it('survives an outage before it is published', async () => {
    const t = reporting(work + claude('Hecho'));
    t.server.failures = [{ match: /POST .*comments/, status: 503 }];
    await expect(step(t.deps)).rejects.toThrow();
    t.server.failures = [];
    await step(t.deps);
    expect(t.server.comments).toHaveLength(1);
    expect(t.agent.prompts).toHaveLength(1);
    expect(t.task.status.category).toBe('review');
  });
});

describe('a blocked task', () => {
  async function failed(prepare?: (t: ReturnType<typeof setup>) => void) {
    const t = setup();
    const task = t.server.addTask('WEB-1', 'Añadir búsqueda');
    t.agent.script = `require('fs').writeFileSync('half.txt', 'x'); process.exit(1)`;
    prepare?.(t);
    await step(t.deps);
    return { ...t, task };
  }

  it('is retried in the same worktree when a person moves it to "to do"', async () => {
    const t = await failed();
    t.task.status = statusOf('todo');
    t.agent.script = `require('fs').writeFileSync('rest.txt', 'y')`;
    await step(t.deps);
    expect(t.task.status.category).toBe('review');
    const files = sh(t.remote, 'ls-tree', '--name-only', BRANCH).split('\n');
    expect(files).toEqual(expect.arrayContaining(['half.txt', 'rest.txt']));
  });

  it('gets its pull request on a retry without changes if only creating it had failed', async () => {
    const t = setup();
    const task = t.server.addTask('WEB-1', 'Añadir búsqueda');
    const open = t.deps.openPullRequest;
    t.deps.openPullRequest = () => Promise.reject(new Error('gh'));
    for (let attempt = 1; attempt < 5; attempt++) await expect(step(t.deps)).rejects.toThrow();
    await step(t.deps);
    expect(task.status.category).toBe('blocked');
    expect(t.remoteBranches()).toContain(BRANCH);

    t.deps.openPullRequest = open;
    t.agent.script = ';';
    task.status = statusOf('todo');
    await step(t.deps);
    expect(task).toMatchObject({
      status: { category: 'review' },
      prUrl: 'https://github.com/x/y/pull/1',
    });

    // With the pull request open, doing nothing is a failure again.
    task.status = statusOf('todo');
    await step(t.deps);
    expect(task.status.category).toBe('blocked');
    expect(t.server.comments.at(-1)!.body).toContain('sin hacer cambios');
    expect(t.pullRequests).toHaveLength(1);
  });

  it('is released if the board has no blocked status', async () => {
    const { task, server } = await failed((t) => {
      t.server.statuses = t.server.statuses.filter(({ category }) => category !== 'blocked');
    });
    expect(task).toMatchObject({ status: { category: 'todo' }, assignee: null });
    expect(server.comments).toHaveLength(1);
  });

  /** A person acts while the agent is running. */
  const meanwhile = (act: (task: ReturnType<typeof setup>['server']['tasks'][0]) => void) =>
    failed((t) => {
      const command = t.deps.command;
      t.deps.command = (prompt) => {
        act(t.server.tasks[0]!);
        return command(prompt);
      };
    });

  it('stays where a person moved it', async () => {
    const { task, store } = await meanwhile((item) => (item.status = statusOf('done')));
    expect(task).toMatchObject({ status: { category: 'done' }, assignee: { slug: 'claude-code' } });
    expect(store.load()).toBeNull();
  });

  it('stays with the person who took it', async () => {
    const { task, server } = await meanwhile(
      (item) => (item.assignee = { type: 'user', slug: 'user', name: 'Yo' }),
    );
    expect(task).toMatchObject({ status: { category: 'in_progress' }, assignee: { slug: 'user' } });
    expect(server.comments).toEqual([]);
  });

  it('is read again if it changes at the last moment', async () => {
    const t = setup();
    const task = t.server.addTask('WEB-1', 'a');
    t.agent.script = 'process.exit(1)';
    t.server.failures = [{ match: /^PATCH/, status: 409, code: 'version_conflict' }];
    await expect(step(t.deps)).rejects.toThrow('version_conflict');
    t.server.failures = [];
    task.status = statusOf('review');
    await step(t.deps);
    expect(task.status.category).toBe('review');
    expect(t.server.comments).toHaveLength(1);
    expect(t.store.load()).toBeNull();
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

  it('blocks a task whose agent was interrupted', async () => {
    const t = setup();
    const task = t.server.addTask('WEB-1', 'Añadir búsqueda', {
      status: statusOf('in_progress'),
    });
    t.store.save(pending(t, 'running'));
    await step(t.deps);
    expect(task.status.category).toBe('blocked');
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
    expect(task.status.category).toBe('blocked');
    expect(t.server.comments[0]!.body).toContain('No se pudo publicar');
    expect(t.server.comments[0]!.body).not.toContain('tok@');
  });

  it('comments only once if blocking has to be repeated', async () => {
    const t = setup();
    t.server.addTask('WEB-1', 'a');
    t.agent.script = 'process.exit(1)';
    t.server.failures = [{ match: /^PATCH/, status: 502 }];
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

describe('an error that does not go away', () => {
  type Setup = ReturnType<typeof setup>;

  /** Repeats the step until it does not throw, as the loop does. Returns how many times it threw. */
  async function failuresOf({ deps }: Setup) {
    for (let count = 0; count < 20; count++) {
      const done = await step(deps).then(
        () => true,
        () => false,
      );
      if (done) return count;
    }
    throw new Error('The task is stuck');
  }

  it.each([400, 403])('blocks the task at once if the API answers %i', async (status) => {
    const t = setup();
    const task = t.server.addTask('WEB-1', 'a', { priority: 'urgent' });
    const other = t.server.addTask('WEB-2', 'b');
    t.server.failures = [{ match: /WEB-1\/move/, status, code: 'rejected' }];
    expect(await failuresOf(t)).toBe(0);
    expect(task.status.category).toBe('blocked');
    expect(t.server.comments[0]!.body).toContain('rejected');
    await step(t.deps);
    expect(other.status.category).toBe('review');
  });

  it('blocks the task even if its comments are rejected', async () => {
    const t = setup();
    const task = t.server.addTask('WEB-1', 'a');
    t.agent.script = 'process.exit(1)';
    t.server.failures = [{ match: /POST .*comments/, status: 400 }];
    expect(await failuresOf(t)).toBe(0);
    expect(task.status.category).toBe('blocked');
    expect(t.events).toContainEqual(expect.objectContaining({ event: 'comment_rejected' }));
  });

  it('blocks a task that can never be claimed', async () => {
    const t = setup();
    const task = t.server.addTask('WEB-1', 'a');
    t.server.failures = [{ match: /claim/, status: 500, code: 'internal_error' }];
    expect(await failuresOf(t)).toBe(4);
    expect(task.status.category).toBe('blocked');
    expect(t.server.comments[0]!.body).toContain('internal_error');
  });

  it('leaves a task that cannot even be blocked, and goes on with the others', async () => {
    const t = setup();
    t.server.addTask('WEB-1', 'a', { priority: 'urgent' });
    const other = t.server.addTask('WEB-2', 'b');
    t.server.failures = [{ match: /WEB-1/, status: 500 }];
    // Four attempts to claim it, and five to block it: the first one is part of the same step.
    expect(await failuresOf(t)).toBe(9);
    expect(t.events).toContainEqual(expect.objectContaining({ event: 'task_abandoned' }));
    await step(t.deps);
    expect(other.status.category).toBe('review');
    expect(await step(t.deps)).toBe(false);
  });

  it('starts the count again in each phase, even if an outage follows the change', async () => {
    const t = setup();
    const task = t.server.addTask('WEB-1', 'a');
    t.deps.openPullRequest = () => Promise.reject(new Error('gh'));
    for (let attempt = 1; attempt < 5; attempt++) await expect(step(t.deps)).rejects.toThrow('gh');
    // The fifth failure gives the task back: the comment is published, and then Ashlar goes down.
    t.server.failures = [{ match: /^PATCH/, status: 503 }];
    await expect(step(t.deps)).rejects.toThrow();
    expect(t.store.load()).toMatchObject({ phase: 'returning', commented: true });
    t.server.failures = [{ match: /^PATCH/, status: 500 }];
    for (let attempt = 1; attempt < 5; attempt++) await expect(step(t.deps)).rejects.toThrow();
    t.server.failures = [];
    await step(t.deps);
    expect(task.status.category).toBe('blocked');
    expect(t.server.comments).toHaveLength(1);
  });

  it('does not publish the plan twice if the task cannot be blocked', async () => {
    const t = setup();
    t.deps.config.planLabel = 'plan';
    const answer = JSON.stringify({ type: 'result', result: 'Tocar a.ts' });
    t.agent.script = `console.log(${JSON.stringify(answer)})`;
    const task = t.server.addTask('WEB-1', 'a', { labels: [{ name: 'plan' }] });
    t.server.failures = [{ match: /^PATCH/, status: 500 }];
    for (let attempt = 1; attempt <= 5; attempt++) await expect(step(t.deps)).rejects.toThrow();
    t.server.failures = [];
    await step(t.deps);
    expect(task.status.category).toBe('blocked');
    expect(t.server.comments).toHaveLength(2);
    expect(t.server.comments.filter(({ body }) => body.includes('Tocar a.ts'))).toHaveLength(1);
  });

  it.each([
    [
      'branch',
      (t: Setup) => {
        sh(t.repo, 'worktree', 'remove', '--force', join(t.store.worktrees, 'WEB-1'));
        sh(t.repo, 'branch', '-D', BRANCH);
      },
      BRANCH,
    ],
    ['repository', (t: Setup) => rmSync(t.repo, { recursive: true }), 'no existe la carpeta'],
  ])('blocks the task if its %s is deleted before publishing', async (_name, remove, reason) => {
    const t = setup();
    const task = t.server.addTask('WEB-1', 'Añadir búsqueda');
    t.server.failures = [{ match: /\/move/, status: 503 }];
    await expect(step(t.deps)).rejects.toThrow();
    t.server.failures = [];
    remove(t);
    expect(await failuresOf(t)).toBe(4);
    expect(task.status.category).toBe('blocked');
    expect(t.server.comments[0]!.body).toContain(reason);
    expect(t.store.load()).toBeNull();
  });

  it.each([
    ['no connection', (t: Setup) => void (t.server.offline = true)],
    ['gateway', (t: Setup) => void (t.server.failures = [{ match: /move/, status: 503 }])],
    ['database', (t: Setup) => void (t.server.failures = [{ match: /./, status: 500 }])],
  ])('is retried without limit if it is an outage: %s', async (_name, breakDown) => {
    const t = setup();
    const task = t.server.addTask('WEB-1', 'a');
    const open = t.deps.openPullRequest;
    t.deps.openPullRequest = (repo, pr) => {
      breakDown(t);
      return open(repo, pr);
    };
    for (let attempt = 0; attempt < 8; attempt++) await expect(step(t.deps)).rejects.toThrow();
    expect(t.store.load()).toMatchObject({ phase: 'publishing', attempts: 0 });
    t.deps.openPullRequest = open;
    Object.assign(t.server, { offline: false, failures: [] });
    await step(t.deps);
    expect(task.status.category).toBe('review');
    expect(t.server.comments).toEqual([]);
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
