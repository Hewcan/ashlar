import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loop } from '../src/loop.ts';
import { step } from '../src/run-task.ts';
import { EVERY_TASK } from '../src/state.ts';
import { setup, sh, statusOf } from './fixtures.ts';

const BRANCH = 'agent/WEB-1-anadir-busqueda';
const SESSION = '0d50eaef-ff34-45f1-959b-118ec6033170';
const print = (value: object) => `console.log(${JSON.stringify(JSON.stringify(value))});`;
const verdict = (fields: object) =>
  print({
    event: 'result',
    result: {
      status: 'SUCCESS',
      structured_output: {
        verdict: 'approved',
        summary: 'Bien',
        issues: [],
        missing: [],
        ...fields,
      },
    },
  });
const APPROVED = verdict({});
const CHANGES = verdict({
  verdict: 'changes',
  issues: [{ file: 'new.txt', severity: 'high', detail: 'Falta la tilde' }],
});
const HANG = 'setInterval(() => {}, 1000)';

/** The agent adds a line to new.txt each time. */
const WORK =
  `require('fs').appendFileSync('new.txt', 'x\\n');` +
  print({ type: 'result', result: 'Hecho', session_id: SESSION });

function reviewed(...scripts: string[]) {
  const t = setup();
  t.deps.config.review = true;
  t.agent.script = WORK;
  t.reviewer.scripts = scripts;
  const task = t.server.addTask('WEB-1', 'Añadir búsqueda', { description: 'Con filtros' });
  const bodies = () => t.server.comments.map(({ body }) => body);
  return { ...t, task, bodies, worktree: join(t.store.worktrees, 'WEB-1') };
}

describe('review', () => {
  it('publishes what is approved, and says so', async () => {
    const t = reviewed(APPROVED);
    await step(t.deps);
    expect(t.task.status.category).toBe('review');
    expect(t.reviewer.messages[0]).toContain('Con filtros');
    expect(t.reviewer.messages[0]).toContain('+x');
    expect(t.bodies()).toEqual([expect.stringContaining('Antigravity: aprobado')]);
    expect(t.pullRequests[0]!.body).toContain('Aprobado por Antigravity');
    expect(t.agent.prompts).toHaveLength(1);
  });

  it('sends the changes to the session of the agent and reviews again', async () => {
    const t = reviewed(CHANGES, APPROVED);
    await step(t.deps);
    expect(t.agent.options).toEqual([{}, { sessionId: SESSION }]);
    expect(t.agent.prompts[1]).toContain('Falta la tilde');
    expect(t.reviewer.messages[1]).toContain('Falta la tilde');
    expect(t.bodies()).toEqual([
      expect.stringContaining('Revisión 1 de Antigravity: pide cambios'),
      expect.stringContaining('Revisión 2 de Antigravity: aprobado'),
    ]);
    expect(sh(t.remote, 'show', `${BRANCH}:new.txt`)).toBe('x\nx');
    expect(t.task.status.category).toBe('review');
  });

  it('starts a new session with the whole task if the old one is lost', async () => {
    const t = reviewed(CHANGES, APPROVED);
    const command = t.deps.command;
    t.deps.command = (prompt, options) => {
      const normal = command(prompt, options);
      return options?.sessionId ? { ...normal, args: ['-e', 'process.exit(1)'] } : normal;
    };
    await step(t.deps);
    expect(t.agent.prompts).toHaveLength(3);
    expect(t.agent.prompts[2]).toContain('Con filtros');
    expect(t.agent.prompts[2]).toContain('Falta la tilde');
    expect(t.task.status.category).toBe('review');
  });

  it('blocks the task when the rounds run out, with what is pending', async () => {
    const t = reviewed(CHANGES, CHANGES, CHANGES, APPROVED);
    await step(t.deps);
    expect(t.task.status.category).toBe('blocked');
    expect(t.agent.prompts).toHaveLength(3);
    expect(t.reviewer.messages).toHaveLength(3);
    expect(t.bodies()).toHaveLength(3);
    expect(t.bodies()[2]).toContain('tras 2 rondas');
    expect(t.bodies()[2]).toContain('Falta la tilde');
    expect(t.remoteBranches()).toEqual(['main']);
    expect(existsSync(t.worktree)).toBe(true);
  });

  it('accepts no rounds at all', async () => {
    const t = reviewed(CHANGES);
    t.deps.config.reviewRounds = 0;
    await step(t.deps);
    expect(t.task.status.category).toBe('blocked');
    expect(t.agent.prompts).toHaveLength(1);
  });

  it('checks the forbidden files after a correction', async () => {
    const t = reviewed(CHANGES, APPROVED);
    const command = t.deps.command;
    t.deps.command = (prompt, options) => {
      if (options?.sessionId) t.agent.script = `require('fs').writeFileSync('.env', 'x');${WORK}`;
      return command(prompt, options);
    };
    await step(t.deps);
    expect(t.task.status.category).toBe('blocked');
    expect(t.bodies().at(-1)).toContain('- `.env`');
    expect(t.reviewer.messages).toHaveLength(1);
  });

  it('warns when Antigravity did the work itself', async () => {
    const t = reviewed();
    t.deps.config.cli = 'antigravity';
    t.agent.script =
      `require('fs').writeFileSync('new.txt', 'x');` + print({ status: 'SUCCESS', response: 'Ya' });
    await step(t.deps);
    expect(t.task.status.category).toBe('review');
    expect(t.reviewer.messages).toEqual([]);
    expect(t.bodies()[0]).toContain('Sin revisión independiente');
    expect(t.pullRequests[0]!.body).toContain('Sin revisión independiente');
  });

  it('leaves the task to the person who takes it between rounds', async () => {
    const t = reviewed(CHANGES);
    const command = t.deps.reviewCommand;
    t.deps.reviewCommand = (message) => {
      t.task.assignee = { type: 'user', slug: 'user', name: 'Yo' };
      return command(message);
    };
    await step(t.deps);
    expect(t.agent.prompts).toHaveLength(1);
    expect(t.task).toMatchObject({
      status: { category: 'in_progress' },
      assignee: { slug: 'user' },
    });
    expect(t.store.load()).toBeNull();
    expect(existsSync(t.worktree)).toBe(true);
  });
});

describe('a review that fails is never an approval', () => {
  it.each([
    ['exit code', 'process.exit(1)'],
    ['approval with an exit code', `${APPROVED} process.exitCode = 1`],
    ['plain text', `console.log('approved')`],
  ])('%s: one more attempt, and then blocked', async (_name, script) => {
    const t = reviewed(script, script, APPROVED);
    await step(t.deps);
    expect(t.reviewer.messages).toHaveLength(2);
    expect(t.task.status.category).toBe('blocked');
    expect(t.bodies()).toEqual([expect.stringContaining('No cuenta como aprobada')]);
    expect(t.pullRequests).toEqual([]);
    expect(existsSync(t.worktree)).toBe(true);
  });

  it('time limit', async () => {
    const t = reviewed(HANG, HANG);
    t.deps.config.reviewTimeoutMs = 300;
    await step(t.deps);
    expect(t.task.status.category).toBe('blocked');
    expect(t.bodies()[0]).toContain('tiempo máximo');
  });

  it('the second attempt can approve', async () => {
    const t = reviewed('process.exit(1)', APPROVED);
    await step(t.deps);
    expect(t.task.status.category).toBe('review');
  });

  it('a diff over the limit of the buffer blocks the task at once', async () => {
    const t = reviewed(APPROVED);
    t.agent.script = `require('fs').writeFileSync('big.txt', 'line\\n'.repeat(7_000_000));${WORK}`;
    await step(t.deps);
    expect(t.reviewer.messages).toEqual([]);
    expect(t.task.status.category).toBe('blocked');
    expect(t.bodies()[0]).toContain('supera 32 MB');
  });
});

describe('a change that does not fit in one review', () => {
  /** Each file takes 120 KB of the diff, so it needs a part of its own. */
  const big = (name: string, lines = 20_000) =>
    `require('fs').writeFileSync('${name}', 'line\\n'.repeat(${lines}));`;
  function split(...scripts: string[]) {
    const t = reviewed(...scripts);
    t.agent.script = big('a.txt') + big('b.txt') + WORK;
    return t;
  }

  it('is approved if all the parts and the closing are', async () => {
    const t = split(APPROVED, APPROVED, verdict({ summary: 'Completa' }));
    await step(t.deps);
    const [first, second, closing] = t.reviewer.messages;
    expect(t.reviewer.messages).toHaveLength(3);
    for (const message of t.reviewer.messages) {
      expect(message).toContain('Con filtros');
      expect(message).toMatch(/<cambiados-\w+>\na\/a\.txt b\/a\.txt\na\/b\.txt b\/b\.txt\na\/new/);
    }
    expect(first).toContain('+++ b/a.txt');
    expect(first).not.toContain('+++ b/b.txt');
    expect(second).toContain('+++ b/b.txt');
    expect(second).toContain('+++ b/new.txt');
    expect(closing).toContain('Parte 2: Bien');
    expect(t.task.status.category).toBe('review');
    expect(t.bodies()).toEqual([expect.stringContaining('aprobado')]);
    expect(t.bodies()[0]).toContain('Revisado en 2 partes. Completa');
    expect(t.pullRequests[0]!.body).toContain('Aprobado por Antigravity');
  });

  it('is rejected if one part is, with the problems of all of them', async () => {
    const other = verdict({ issues: [{ file: 'b.txt', severity: 'low', detail: 'Sobra' }] });
    const t = split(CHANGES, other, APPROVED);
    t.deps.config.reviewRounds = 0;
    await step(t.deps);
    expect(t.reviewer.messages).toHaveLength(3);
    expect(t.task.status.category).toBe('blocked');
    expect(t.bodies()[0]).toContain('Falta la tilde');
    expect(t.bodies()[0]).toContain('Sobra');
    expect(t.pullRequests).toEqual([]);
  });

  it.each([
    ['dismisses', APPROVED, 'review'],
    ['confirms', verdict({ verdict: 'changes', missing: ['Los tests'] }), 'blocked'],
  ])('the closing %s what a part misses', async (_name, closing, category) => {
    const t = split(verdict({ verdict: 'changes', missing: ['Los tests'] }), APPROVED, closing);
    t.deps.config.reviewRounds = 0;
    await step(t.deps);
    expect(t.reviewer.messages[2]).toContain('Echa en falta: Los tests');
    expect(t.task.status.category).toBe(category);
  });

  it.each([
    ['a part', [APPROVED, 'process.exit(1)']],
    ['the closing', [APPROVED, APPROVED, 'process.exit(1)']],
  ])('is not approved if %s fails: everything is reviewed again', async (_name, scripts) => {
    const t = split(...scripts, APPROVED, APPROVED, APPROVED);
    await step(t.deps);
    expect(t.reviewer.messages).toHaveLength(scripts.length + 3);
    expect(t.task.status.category).toBe('review');

    const twice = split(...scripts, ...scripts, APPROVED);
    await step(twice.deps);
    expect(twice.reviewer.messages).toHaveLength(scripts.length * 2);
    expect(twice.task.status.category).toBe('blocked');
    expect(twice.bodies()).toEqual([expect.stringContaining('No cuenta como aprobada')]);
    expect(twice.pullRequests).toEqual([]);
  });

  it.each([
    ['a file is too big', big('a.txt') + big('big.txt', 40_000), 5, 'un solo archivo'],
    ['it needs too many parts', big('a.txt') + big('b.txt'), 1, 'máximo de partes'],
  ])('is published without a review if %s', async (_name, script, maxParts, reason) => {
    const t = reviewed(APPROVED);
    t.agent.script = script + WORK;
    t.deps.config.reviewMaxParts = maxParts;
    await step(t.deps);
    expect(t.reviewer.messages).toEqual([]);
    expect(t.task.status.category).toBe('review');
    expect(t.bodies()).toEqual([expect.stringContaining('Sin revisar')]);
    expect(t.bodies()[0]).toContain(reason);
    const [pr] = t.pullRequests;
    expect(pr!.body).toContain('Sin revisar');
    expect(pr!.body).not.toContain('Aprobado');
    expect(pr!.warning).toContain('Sin revisar');
  });
});

describe('a reviewer without quota or session', () => {
  const failed = (error: string) =>
    `${print({ event: 'result', result: { status: 'ERROR', error } })} process.exitCode = 1;`;

  it.each([
    ['quota', failed('RESOURCE_EXHAUSTED'), 'sin cuota'],
    ['session', failed('UNAUTHENTICATED'), 'sesión válida'],
    ['plain text', `console.error('Not logged in'); process.exit(1)`, 'sesión válida'],
  ])('%s: the queue waits and the work is kept', async (_name, script, reason) => {
    const t = reviewed(script, script, script, APPROVED);
    const other = t.server.addTask('WEB-2', 'Otra', { priority: 'low' });
    for (let failures = 1; failures <= 3; failures++) {
      await step(t.deps);
      expect(await step(t.deps)).toBe(false);
      expect(t.reviewer.messages).toHaveLength(failures);
      const { until } = t.store.waits[EVERY_TASK]!;
      expect(Math.round((until - Date.now()) / 3_600_000)).toBe(2 ** (failures - 1));
      t.store.waits = { [EVERY_TASK]: { until: 0, failures } };
    }
    expect(t.task.status.category).toBe('in_progress');
    expect(other.status.category).toBe('todo');
    expect(t.bodies()).toEqual([expect.stringContaining(reason)]);

    await step(t.deps);
    expect(t.task.status.category).toBe('review');
    expect(t.agent.prompts).toHaveLength(1);
    expect(t.store.waits).toEqual({});
  });

  it('is not confused with what the model writes', async () => {
    const script = `${print({ event: 'text', text: 'quota exceeded, 401' })} process.exitCode = 1;`;
    const t = reviewed(script, script);
    await step(t.deps);
    expect(t.task.status.category).toBe('blocked');
    expect(t.store.waits).toEqual({});
  });

  it('comments during the wait if the API was down', async () => {
    const t = reviewed(failed('RESOURCE_EXHAUSTED'));
    t.server.failures = [{ match: /POST .*comments/, status: 503 }];
    await expect(step(t.deps)).rejects.toThrow();
    t.server.failures = [];
    expect(await step(t.deps)).toBe(false);
    expect(await step(t.deps)).toBe(false);
    expect(t.bodies()).toHaveLength(1);
    expect(t.reviewer.messages).toHaveLength(1);
  });
});

describe('restarts during the review', () => {
  it('goes on with the review if the service stops', async () => {
    const t = reviewed(HANG, APPROVED);
    const command = t.deps.reviewCommand;
    t.deps.reviewCommand = (message) => {
      setTimeout(() => t.stop.abort(), 500);
      return command(message);
    };
    await loop(t.deps);
    expect(t.store.load()).toMatchObject({ phase: 'reviewing', reviewFailures: 0 });
    expect(t.server.comments).toEqual([]);

    await step({ ...t.deps, signal: new AbortController().signal, reviewCommand: command });
    expect(t.task.status.category).toBe('review');
    expect(t.agent.prompts).toHaveLength(1);
  });

  it('goes on with the correction if the service stops', async () => {
    const t = reviewed(CHANGES, APPROVED);
    const command = t.deps.command;
    t.deps.command = (prompt, options) => {
      const normal = command(prompt, options);
      if (!options?.sessionId) return normal;
      setTimeout(() => t.stop.abort(), 500);
      return { ...normal, args: ['-e', HANG] };
    };
    await loop(t.deps);
    expect(t.store.load()).toMatchObject({ phase: 'fixing', sessionId: SESSION });

    await step({ ...t.deps, signal: new AbortController().signal, command });
    expect(t.task.status.category).toBe('review');
    expect(t.bodies().filter((body) => body.includes('pide cambios'))).toHaveLength(1);
  });

  it('does not repeat a review whose comment could not be published', async () => {
    const t = reviewed(CHANGES, APPROVED);
    t.server.failures = [{ match: /POST .*comments/, status: 503 }];
    await expect(step(t.deps)).rejects.toThrow();
    expect(t.store.load()?.phase).toBe('fixing');
    t.server.failures = [];
    await step(t.deps);
    expect(t.reviewer.messages).toHaveLength(2);
    expect(t.bodies()).toHaveLength(2);
    expect(t.task.status.category).toBe('review');
  });

  it('publishes only the commit that was approved', async () => {
    const t = reviewed(APPROVED);
    t.server.failures = [{ match: /POST .*comments/, status: 503 }];
    await expect(step(t.deps)).rejects.toThrow();
    writeFileSync(join(t.worktree, 'later.txt'), 'x');
    sh(t.worktree, 'add', '.');
    sh(t.worktree, 'commit', '-qm', 'later');
    t.server.failures = [];
    await step(t.deps);
    expect(t.task.status.category).toBe('blocked');
    expect(t.bodies()[0]).toContain('cambió después');
    expect(t.remoteBranches()).toEqual(['main']);
  });

  it('starts the count again when a person retries a blocked task', async () => {
    const t = reviewed(CHANGES, CHANGES, CHANGES, APPROVED);
    await step(t.deps);
    t.task.status = statusOf('todo');
    await step(t.deps);
    expect(t.task.status.category).toBe('review');
    expect(t.agent.prompts[3]).toContain('Falta la tilde');
  });
});
