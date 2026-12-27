import type { CleanupItem } from '@ashlar/shared';
import { readdir, rm, stat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import * as git from './git.ts';
import { messageOf } from './log.ts';
import type { Deps } from './run-task.ts';

type CleanupDeps = Pick<Deps, 'config' | 'api' | 'store' | 'log'>;

/** Deletes the local copy of the agent branches whose remote branch is gone, and reports it. */
export async function cleanBranches({ api, store, log }: CleanupDeps): Promise<void> {
  // First of all: without this list there is no way to know what must not be deleted.
  const due = (await api.cleanupDue()).filter((item) => git.AGENT_BRANCH.test(item.branch));
  const active = store.load();
  const repos = new Set((await api.boards()).flatMap(({ repoPath }) => repoPath ?? []));

  for (const repo of repos) {
    if (!isAbsolute(repo) || !(await git.isRepo(repo))) continue;
    try {
      await git.fetchOrigin(repo);
      const items = due.filter((item) => item.repoPath === repo);
      const keep = new Set(
        items.filter(({ action }) => action === 'report_only').map(({ branch }) => branch),
      );
      if (active) keep.add(active.branch);

      const deleted = new Set<string>();
      for (const branch of await git.listAgentBranches(repo)) {
        try {
          const state = await git.goneState(repo, branch);
          if (state === 'keep') continue;
          if (keep.has(branch) || state === 'unpushed_commits') {
            const reason = keep.has(branch) ? 'in_use_or_report_only' : state;
            log('warn', 'branch_kept', { repo, branch, reason });
            continue;
          }
          await git.deleteLocal(repo, branch, store.worktrees);
          deleted.add(branch);
          log('info', 'branch_deleted', { repo, branch });
        } catch (error) {
          log('warn', 'branch_kept', { repo, branch, reason: messageOf(error) });
        }
      }
      for (const item of items) await report(item, repo, deleted.has(item.branch));
    } catch (error) {
      log('error', 'cleanup_failed', { repo, reason: messageOf(error) });
    }
  }

  /** Only what is a fact: neither copy exists any more. Remote branches are never deleted. */
  async function report({ task, branch }: CleanupItem, repo: string, deleted: boolean) {
    if ((await git.localTip(repo, branch)) || (await git.remoteTip(repo, branch))) return;
    const local = deleted ? 'deleted' : 'not_found';
    await api
      .reportCleanup(task, { branch, local, remote: 'not_found' })
      .catch((error: unknown) =>
        log('warn', 'cleanup_not_reported', { task, branch, reason: messageOf(error) }),
      );
  }
}

export async function cleanLogs({ config, store }: CleanupDeps, now = Date.now()): Promise<void> {
  const oldest = now - config.logRetentionDays * 86_400_000;
  for (const name of await readdir(store.logs)) {
    const path = join(store.logs, name);
    if ((await stat(path)).mtimeMs < oldest) await rm(path);
  }
}

const pad = (value: number) => String(value).padStart(2, '0');

/** Runs the cleanup once a day, after its time. If the machine was off, at the next start. */
export async function cleanupIfDue(deps: CleanupDeps, now = new Date()): Promise<void> {
  const { config, store, log } = deps;
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  if (`${pad(now.getHours())}:${pad(now.getMinutes())}` < config.cleanupTime) {
    // Freshly installed before the time of the day: tonight is the first one.
    if (store.lastCleanup === null) store.lastCleanup = '';
    return;
  }
  const last = store.lastCleanup;
  if (last !== null && last >= today) return;
  store.lastCleanup = today;
  if (last === null) return; // Installed after today's time: wait until tomorrow.
  try {
    await cleanBranches(deps);
    await cleanLogs(deps);
    log('info', 'cleanup_finished');
  } catch (error) {
    log('error', 'cleanup_failed', { reason: messageOf(error) });
  }
}
