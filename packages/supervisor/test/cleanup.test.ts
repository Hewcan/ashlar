import { existsSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cleanBranches, cleanLogs, cleanupIfDue } from '../src/cleanup.ts';
import { step } from '../src/run-task.ts';
import { setup, sh } from './fixtures.ts';

const BRANCH = 'agent/WEB-1-a';

/** A task already in review, with its branch pushed. */
async function published() {
  const t = setup();
  t.server.addTask('WEB-1', 'a');
  await step(t.deps);
  const worktree = join(t.store.worktrees, 'WEB-1');
  const deleteRemote = () => sh(t.remote, 'branch', '-D', BRANCH);
  const hasLocal = () => sh(t.repo, 'branch', '--list', BRANCH) !== '';
  const due = (action: string) =>
    t.server.due.push({ task: 'WEB-1', branch: BRANCH, repoPath: t.repo, action });
  return { ...t, worktree, deleteRemote, hasLocal, due };
}

describe('nightly cleanup', () => {
  it('deletes the branch and its worktree when the remote is gone, and reports it', async () => {
    const t = await published();
    t.due('verify');
    t.deleteRemote();
    await cleanBranches(t.deps);
    expect(t.hasLocal()).toBe(false);
    expect(existsSync(t.worktree)).toBe(false);
    expect(t.server.results).toEqual([
      { task: 'WEB-1', branch: BRANCH, local: 'deleted', remote: 'not_found' },
    ]);
  });

  it('keeps the branch while the remote exists, even in a single-branch clone', async () => {
    const t = await published();
    t.due('delete');
    sh(t.repo, 'config', 'remote.origin.fetch', '+refs/heads/main:refs/remotes/origin/main');
    sh(t.repo, 'update-ref', '-d', `refs/remotes/origin/${BRANCH}`);
    await cleanBranches(t.deps);
    expect(t.hasLocal()).toBe(true);
    expect(t.remoteBranches()).toContain(BRANCH);
    expect(t.server.results).toEqual([]);
  });

  it('keeps branches that were never pushed and those of people', async () => {
    const t = await published();
    sh(t.repo, 'branch', 'agent/WEB-9-local');
    sh(t.repo, 'branch', 'feature');
    t.deleteRemote();
    await cleanBranches(t.deps);
    const names = sh(t.repo, 'branch', '--format=%(refname:short)').split('\n');
    expect(names.sort()).toEqual(['agent/WEB-9-local', 'feature', 'main']);
  });

  it('keeps commits that were not pushed', async () => {
    const t = await published();
    t.deleteRemote();
    sh(t.worktree, 'commit', '--quiet', '--allow-empty', '-m', 'later');
    await cleanBranches(t.deps);
    expect(t.hasLocal()).toBe(true);
  });

  it('keeps uncommitted changes', async () => {
    const t = await published();
    t.deleteRemote();
    writeFileSync(join(t.worktree, 'draft.txt'), 'x');
    await cleanBranches(t.deps);
    expect(existsSync(join(t.worktree, 'draft.txt'))).toBe(true);
    expect(t.hasLocal()).toBe(true);
  });

  it('obeys report_only', async () => {
    const t = await published();
    t.due('report_only');
    t.deleteRemote();
    await cleanBranches(t.deps);
    expect(t.hasLocal()).toBe(true);
    expect(t.server.results).toEqual([]);
  });

  it('deletes nothing if the list or the remote cannot be read', async () => {
    const t = await published();
    t.deleteRemote();
    t.server.failures = [{ match: /cleanup\/due/, status: 500 }];
    await expect(cleanBranches(t.deps)).rejects.toThrow();
    t.server.failures = [];
    sh(t.repo, 'remote', 'set-url', 'origin', join(t.dir, 'missing.git'));
    await cleanBranches(t.deps);
    expect(t.hasLocal()).toBe(true);
  });

  it('starts from the base again if the task returns after its branch is gone', async () => {
    const t = await published();
    t.deleteRemote();
    t.server.tasks[0]!.status = { name: 'todo', category: 'todo' };
    t.agent.script = `require('fs').writeFileSync('again.txt', 'x')`;
    await step(t.deps);
    const files = sh(t.remote, 'ls-tree', '--name-only', BRANCH).split('\n');
    expect(files).toEqual(['README.md', 'again.txt']);
  });
});

it('runs once a day after its time, and not on the day it is installed', async () => {
  const t = setup();
  const at = async (day: number, hour: number) => {
    t.server.calls = [];
    await cleanupIfDue(t.deps, new Date(2026, 11, day, hour));
    return t.server.calls.includes('GET /cleanup/due');
  };
  expect(await at(1, 12)).toBe(false);
  expect(await at(2, 2)).toBe(false);
  expect(await at(2, 4)).toBe(true);
  expect(await at(2, 5)).toBe(false);
  expect(await at(4, 20)).toBe(true);
});

it('deletes old logs', async () => {
  const t = setup();
  const [old, recent] = ['old.log', 'recent.log'].map((name) => join(t.store.logs, name));
  for (const path of [old!, recent!]) writeFileSync(path, '');
  const past = new Date(Date.now() - 31 * 86_400_000);
  utimesSync(old!, past, past);
  await cleanLogs(t.deps);
  expect([existsSync(old!), existsSync(recent!)]).toEqual([false, true]);
});
