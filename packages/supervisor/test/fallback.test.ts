import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { step } from '../src/run-task.ts';
import { EVERY_TASK } from '../src/state.ts';
import { setup, sh, statusOf } from './fixtures.ts';

const BRANCH = 'agent/WEB-1-anadir-busqueda';
const print = (value: object) => `console.log(${JSON.stringify(JSON.stringify(value))});`;
const write = (name: string) => `require('fs').writeFileSync('${name}', 'x');`;
const claude = (fields: object) => print({ type: 'result', session_id: 's-1', ...fields });
const agy = (fields: object) => print({ status: 'SUCCESS', conversation_id: 'c-1', ...fields });

const LIMIT = "You've hit your session limit · resets 3am";
const NO_QUOTA = `${claude({ is_error: true, result: LIMIT })} process.exitCode = 1;`;
const AGY_NO_QUOTA = `${agy({ status: 'ERROR', error: 'RESOURCE_EXHAUSTED' })} process.exitCode = 1;`;
const verdict = (value: string, detail = 'Falta la tilde') =>
  print({
    event: 'result',
    result: {
      status: 'SUCCESS',
      structured_output: {
        verdict: value,
        summary: 'Resumen',
        issues: value === 'approved' ? [] : [{ file: 'a', severity: 'high', detail }],
        missing: [],
      },
    },
  });

/** Scripts of Claude Code and of Antigravity, in the order they are used. */
function fallback(scripts: { claude: string[]; agy?: string[]; reviews?: string[] }) {
  const t = setup();
  Object.assign(t.deps.config, { fallback: true, review: true });
  t.reviewer.scripts = scripts.reviews ?? [];
  const runs: { cli: 'claude' | 'agy'; prompt: string }[] = [];
  t.deps.command = (prompt, options = {}) => {
    const cli = options.takeOver ? 'agy' : 'claude';
    runs.push({ cli, prompt });
    const script = scripts[cli]?.shift() ?? 'process.exit(9)';
    return { file: process.execPath, args: ['-e', script], input: prompt };
  };
  const task = t.server.addTask('WEB-1', 'Añadir búsqueda', { description: 'Con filtros' });
  const bodies = () => t.server.comments.map(({ body }) => body);
  const clis = () => runs.map(({ cli }) => cli);
  /** As if the wait were over. */
  const later = () => {
    t.store.waits = Object.fromEntries(
      Object.entries(t.store.waits).map(([key, wait]) => [key, { ...wait, until: 0 }]),
    );
  };
  return { ...t, runs, clis, task, bodies, later };
}

describe('when Claude Code runs out of quota', () => {
  it('Antigravity finishes the work, without an independent review', async () => {
    const t = fallback({
      claude: [write('half.txt') + NO_QUOTA],
      agy: [write('rest.txt') + agy({ response: 'Terminado' })],
    });
    await step(t.deps);
    expect(t.clis()).toEqual(['claude', 'agy']);
    expect(t.runs[1]!.prompt).toContain('Con filtros');
    expect(t.runs[1]!.prompt).toContain('?? half.txt');
    expect(t.task).toMatchObject({ status: { category: 'review' }, branch: BRANCH });
    expect(t.reviewer.messages).toEqual([]);
    expect(t.bodies()).toHaveLength(1);
    expect(t.bodies()[0]).toContain('Sin revisión independiente');
    expect(t.pullRequests[0]!.body).toContain('Sin revisión independiente');
    const files = sh(t.remote, 'ls-tree', '--name-only', BRANCH).split('\n');
    expect(files).toEqual(expect.arrayContaining(['half.txt', 'rest.txt']));
  });

  it('is recognized without JSON, and only in the messages of the CLI', async () => {
    const t = fallback({
      claude: [`console.error('Claude AI usage limit reached'); process.exitCode = 1;`],
      agy: [write('a.txt') + agy({ response: 'Ya' })],
    });
    await step(t.deps);
    expect(t.clis()).toEqual(['claude', 'agy']);
  });

  it('is not confused with another failure', async () => {
    const t = fallback({ claude: [`${claude({ result: LIMIT })} process.exitCode = 1;`] });
    await step(t.deps);
    expect(t.clis()).toEqual(['claude']);
    expect(t.task.status.category).toBe('blocked');
    expect(t.store.waits).toEqual({});
  });

  it('the task waits if it happens during a correction and the fallback is off', async () => {
    const t = fallback({
      claude: [write('a.txt') + claude({ result: 'Hecho' }), NO_QUOTA],
      reviews: [verdict('changes')],
    });
    t.deps.config.fallback = false;
    await step(t.deps);
    expect(t.clis()).toEqual(['claude', 'claude']);
    expect(t.task.status.category).toBe('todo');
  });

  it('also during a correction, with what the review asked for', async () => {
    const t = fallback({
      claude: [write('a.txt') + claude({ result: 'Hecho' }), NO_QUOTA],
      agy: [write('b.txt') + agy({ response: 'Corregido' })],
      reviews: [verdict('changes')],
    });
    await step(t.deps);
    // The session is not started again: there is no quota for that either.
    expect(t.clis()).toEqual(['claude', 'claude', 'agy']);
    expect(t.runs[2]!.prompt).toContain('Falta la tilde');
    expect(t.runs[2]!.prompt).toContain('+x');
    expect(t.reviewer.messages).toHaveLength(1);
    expect(t.task.status.category).toBe('review');
    expect(t.bodies().at(-1)).toContain('Sin revisión independiente');
  });

  it('the forbidden files still block the task', async () => {
    const t = fallback({ claude: [NO_QUOTA], agy: [write('.env') + agy({ response: 'Ya' })] });
    await step(t.deps);
    expect(t.task.status.category).toBe('blocked');
    expect(t.bodies()[0]).toContain('- `.env`');
  });

  it('Antigravity can write the plan', async () => {
    const t = fallback({ claude: [NO_QUOTA], agy: [agy({ response: '1. Tocar a.ts' })] });
    t.deps.config.planLabel = 'plan';
    t.task.labels = [{ name: 'plan' }];
    await step(t.deps);
    expect(t.bodies()).toEqual([expect.stringContaining('**Plan de Antigravity:**')]);
    expect(t.task.status.category).toBe('blocked');
  });
});

describe('without quota or session, the whole queue waits', () => {
  const LOGIN = 'Not logged in · Please run /login';
  const EXPIRED = `${claude({ is_error: true, result: LOGIN })} process.exitCode = 1;`;
  const PLAIN = `console.log('${LOGIN}'); process.exitCode = 1;`;

  it.each([
    ['quota, no fallback', NO_QUOTA, false, 'sin cuota'],
    ['session, no fallback', EXPIRED, false, 'sesión válida'],
    ['session, with fallback', EXPIRED, true, 'sesión válida'],
    // With every option off, the output is plain text and goes straight to the log.
    ['quota, plain text', `console.log("${LIMIT}"); process.exitCode = 1;`, false, 'sin cuota'],
    ['session, plain text', PLAIN, false, 'sesión válida'],
  ])('%s', async (_name, script, withFallback, reason) => {
    const t = fallback({ claude: [script, script] });
    Object.assign(t.deps.config, { fallback: withFallback, review: false });
    const other = t.server.addTask('WEB-2', 'Otra', { priority: 'low' });
    await step(t.deps);
    expect(await step(t.deps)).toBe(false);
    expect(t.clis()).toEqual(['claude']);
    expect(t.task).toMatchObject({
      status: { category: 'todo' },
      assignee: { slug: 'claude-code' },
    });
    expect(other.status.category).toBe('todo');
    expect(t.bodies()).toEqual([expect.stringContaining(reason)]);

    t.later();
    await step(t.deps);
    expect(t.store.waits[EVERY_TASK]!.failures).toBe(2);
    expect(t.bodies()).toHaveLength(1);
  });
});

describe('the waits start again once the agent has worked', () => {
  const DONE = write('a.txt') + claude({ result: 'Hecho' });
  const REVIEWER_NO_QUOTA = `console.error('RESOURCE_EXHAUSTED'); process.exit(1)`;

  it.each([
    ['the reviewer fails', [DONE], [REVIEWER_NO_QUOTA], 'Revisión aplazada'],
    ['the correction fails', [DONE, NO_QUOTA], [verdict('changes')], 'Tarea aplazada'],
  ])('%s', async (_name, scripts, reviews, comment) => {
    const t = fallback({ claude: [NO_QUOTA, NO_QUOTA, ...scripts], reviews });
    t.deps.config.fallback = false;
    for (let attempt = 0; attempt < 2; attempt++) {
      await step(t.deps);
      t.later();
    }
    expect(t.store.waits[EVERY_TASK]!.failures).toBe(2);
    await step(t.deps);
    for (const { failures } of Object.values(t.store.waits)) expect(failures).toBe(1);
    expect(EVERY_TASK in t.store.waits).toBe(true);
    expect(t.bodies().at(-1)).toContain(comment);
  });

  it('the log says until when the queue really waits', async () => {
    const t = fallback({ claude: [NO_QUOTA] });
    t.deps.config.fallback = false;
    t.store.waits = { [EVERY_TASK]: { until: 0, failures: 3 } };
    await step(t.deps);
    const until = new Date(t.store.waits[EVERY_TASK]!.until).toISOString();
    expect(t.events).toContainEqual(expect.objectContaining({ event: 'task_postponed', until }));
  });
});

describe('when Antigravity cannot go on either', () => {
  it.each([
    ['no quota', AGY_NO_QUOTA, true],
    ['a failure', 'process.exit(1)', false],
    ['a denied action', agy({ response: '', denied_actions: [{ action: 'command' }] }), false],
  ])('%s: the task waits in "to do", still assigned', async (_name, script, everyTask) => {
    const t = fallback({ claude: [write('half.txt') + NO_QUOTA], agy: [script] });
    await step(t.deps);
    expect(t.task).toMatchObject({
      status: { category: 'todo' },
      assignee: { slug: 'claude-code' },
    });
    expect(t.server.calls).not.toContain('POST /tasks/WEB-1/release');
    expect(t.bodies()).toEqual([expect.stringContaining('Tarea aplazada')]);
    expect(existsSync(join(t.store.worktrees, 'WEB-1', 'half.txt'))).toBe(true);
    expect(t.store.load()).toBeNull();
    expect(EVERY_TASK in t.store.waits).toBe(everyTask);

    // It does not insist, not even after a restart: the wait is on disk.
    expect(await step(t.deps)).toBe(false);
    expect(t.runs).toHaveLength(2);
  });

  it('a missing program counts as a failure', async () => {
    const t = fallback({ claude: [NO_QUOTA] });
    const command = t.deps.command;
    t.deps.command = (prompt, options) =>
      options?.takeOver ? { file: 'does-not-exist-agy', args: [] } : command(prompt, options);
    await step(t.deps);
    expect(t.task.status.category).toBe('todo');
    expect(t.bodies()[0]).toContain('ENOENT');
  });

  it('waits longer each time, up to a day, with a single comment', async () => {
    const t = fallback({
      claude: Array<string>(7).fill(NO_QUOTA),
      agy: Array<string>(7).fill(AGY_NO_QUOTA),
    });
    const hours: number[] = [];
    for (let attempt = 0; attempt < 6; attempt++) {
      await step(t.deps);
      hours.push(Math.round((t.store.waits['WEB-1']!.until - Date.now()) / 3_600_000));
      t.later();
    }
    expect(hours).toEqual([1, 2, 4, 8, 16, 24]);
    expect(t.bodies()).toHaveLength(1);
  });

  it('later goes on in the same worktree, and forgets the waits', async () => {
    const t = fallback({
      claude: [write('half.txt') + NO_QUOTA, write('rest.txt') + claude({ result: 'Hecho' })],
      agy: [AGY_NO_QUOTA],
      reviews: [verdict('approved')],
    });
    await step(t.deps);
    t.later();
    await step(t.deps);
    expect(t.task.status.category).toBe('review');
    expect(t.store.waits).toEqual({});
    expect(sh(t.remote, 'ls-tree', '--name-only', BRANCH)).toContain('half.txt');
    // Antigravity changed nothing, so its review is worth as much as always.
    expect(t.bodies().at(-1)).not.toContain('independiente');
  });

  it('says that the review is partly its own if it left some work', async () => {
    const t = fallback({
      claude: [NO_QUOTA, write('rest.txt') + claude({ result: 'Hecho' })],
      agy: [write('half.txt') + AGY_NO_QUOTA],
      reviews: [verdict('approved')],
    });
    await step(t.deps);
    t.later();
    await step(t.deps);
    expect(t.task.status.category).toBe('review');
    expect(t.bodies().at(-1)).toContain('no del todo independiente');
    expect(t.pullRequests[0]!.body).toContain('no del todo independiente');
  });

  it('lets the other tasks go on if it was not the quota', async () => {
    const t = fallback({
      claude: [NO_QUOTA, write('a.txt') + claude({ result: 'Hecho' })],
      agy: ['process.exit(1)'],
      reviews: [verdict('approved')],
    });
    const other = t.server.addTask('WEB-2', 'Otra', { priority: 'low' });
    await step(t.deps);
    await step(t.deps);
    expect(t.task.status.category).toBe('todo');
    expect(other.status.category).toBe('review');
  });

  it('finishes postponing after a restart', async () => {
    const t = fallback({ claude: [NO_QUOTA], agy: [AGY_NO_QUOTA] });
    t.server.failures = [{ match: /^PATCH/, status: 503 }];
    await expect(step(t.deps)).rejects.toThrow();
    expect(t.store.load()?.phase).toBe('postponing');
    t.server.failures = [];
    await step(t.deps);
    expect(t.task.status).toEqual(statusOf('todo'));
    expect(t.bodies()).toHaveLength(1);
    expect(t.runs).toHaveLength(2);
    expect(t.store.waits['WEB-1']!.failures).toBe(1);
  });
});
