import { existsSync } from 'node:fs';
import { mkdir, realpath } from 'node:fs/promises';
import { dirname } from 'node:path';
import { CommandError, run } from './exec.ts';

/** The only branches the supervisor ever creates, pushes or deletes. */
export const AGENT_BRANCH = /^agent\/[A-Za-z0-9]+(-[A-Za-z0-9]+)*$/;

function assertAgentBranch(branch: string): void {
  if (!AGENT_BRANCH.test(branch)) throw new Error(`Refusing to touch the branch "${branch}"`);
}

export function branchFor(key: string, title: string): string {
  const slug = title
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 50)
    .replace(/^-+|-+$/g, '');
  return `agent/${key}${slug && `-${slug}`}`;
}

/**
 * Hooks are off because the agent can write to the repository: a hook of its own would run
 * with the supervisor's credentials.
 */
const git = (cwd: string, ...args: string[]) =>
  run('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', ...args], cwd);

/** Commit a ref points to, or null if it does not exist. */
async function resolve(repo: string, ref: string): Promise<string | null> {
  const found = await git(repo, 'for-each-ref', '--format=%(refname) %(objectname)', ref);
  const line = found.split('\n').find((item) => item.startsWith(`${ref} `));
  return line?.split(' ')[1] ?? null;
}

const localRef = (branch: string) => `refs/heads/${branch}`;
const remoteRef = (branch: string) => `refs/remotes/origin/${branch}`;
export const localTip = (repo: string, branch: string) => resolve(repo, localRef(branch));
export const remoteTip = (repo: string, branch: string) => resolve(repo, remoteRef(branch));

export async function isRepo(path: string): Promise<boolean> {
  if (!existsSync(path)) return false;
  return git(path, 'rev-parse', '--git-dir').then(
    () => true,
    () => false,
  );
}

/**
 * The refspec is explicit because a single-branch clone would not track the agent branches,
 * and all of them would look deleted.
 */
export const fetchOrigin = (repo: string) =>
  git(repo, 'fetch', '--quiet', '--prune', 'origin', '+refs/heads/*:refs/remotes/origin/*');

// Last commit the supervisor pushed. git drops this setting when the branch is deleted.
const pushedKey = (branch: string) => `branch.${branch}.ashlarpushed`;
const lastPushed = (repo: string, branch: string) =>
  git(repo, 'config', '--local', '--default', '', '--get', pushedKey(branch));

// Antigravity took part in the branch, so its review is not fully independent.
const helpedKey = (branch: string) => `branch.${branch}.ashlarantigravity`;
export const markHelped = (repo: string, branch: string) =>
  git(repo, 'config', '--local', helpedKey(branch), 'true');
export const unmarkHelped = (repo: string, branch: string) =>
  git(repo, 'config', '--local', '--unset', helpedKey(branch));
export const wasHelped = async (repo: string, branch: string) =>
  (await git(repo, 'config', '--local', '--default', '', '--get', helpedKey(branch))) === 'true';

/** Pending changes, and everything the worktree changes since the branch left the base. */
export async function workSoFar(path: string, base: string) {
  const start = await git(path, 'merge-base', 'HEAD', remoteRef(base));
  return {
    status: await git(path, 'status', '--short', '--untracked-files=all'),
    diff: await git(path, 'diff', '--no-ext-diff', '--no-textconv', '--no-color', start),
  };
}

async function worktrees(repo: string): Promise<{ path: string; branch: string | null }[]> {
  const output = await git(repo, 'worktree', 'list', '--porcelain');
  return output.split(/\n\n+/).map((block) => ({
    path: /^worktree (.+)$/m.exec(block)?.[1] ?? '',
    branch: /^branch refs\/heads\/(.+)$/m.exec(block)?.[1] ?? null,
  }));
}

const samePath = async (a: string, b: string) => (await realpath(a)) === (await realpath(b));
const isClean = async (path: string) => (await git(path, 'status', '--porcelain')) === '';

/** Leaves a worktree on the branch, reusing what an earlier attempt or review left behind. */
export async function prepareWorktree(
  repo: string,
  path: string,
  branch: string,
  base: string,
): Promise<void> {
  assertAgentBranch(branch);
  await git(repo, 'worktree', 'prune');
  // The previous pull request is closed and its branch deleted: start again from the base.
  if ((await goneState(repo, branch)) === 'gone') await deleteLocal(repo, branch, dirname(path));

  const current = (await worktrees(repo)).find((item) => item.branch === branch);
  if (current) {
    if (!existsSync(path) || !(await samePath(current.path, path))) {
      throw new CommandError(`${branch} is already checked out in ${current.path}`);
    }
  } else {
    if (existsSync(path)) throw new CommandError(`${path} exists and is not on ${branch}`);
    await mkdir(dirname(path), { recursive: true });
    if (await localTip(repo, branch)) {
      await git(repo, 'worktree', 'add', '--quiet', path, branch);
    } else {
      const start = (await remoteTip(repo, branch)) ? remoteRef(branch) : remoteRef(base);
      await git(repo, 'worktree', 'add', '--quiet', '--no-track', '-b', branch, path, start);
    }
  }
  // Someone may have added commits to the pull request.
  if (await remoteTip(repo, branch)) {
    await git(path, 'merge', '--quiet', '--ff-only', remoteRef(branch));
  }
}

const paths = (output: string) => output.split(/[\0\n]/).filter(Boolean);

/** Files with uncommitted changes, except the ignored and the deleted ones. */
export async function pendingFiles(path: string): Promise<string[]> {
  const changed = ['diff', '--name-only', '-z', '--no-renames', '--diff-filter=d', 'HEAD'];
  return [
    ...paths(await git(path, ...changed)),
    ...paths(await git(path, 'ls-files', '-z', '--others', '--exclude-standard')),
  ];
}

/**
 * Files that any commit of the branch adds or changes, even if a later one deletes them: they
 * would be published with the history. Of a merge, only what comes from none of its parents.
 */
export async function committedFiles(
  repo: string,
  branch: string,
  base: string,
): Promise<string[]> {
  const options = ['--format=', '--name-only', '-z', '--no-renames', '--diff-filter=d', '-c'];
  const range = [localRef(branch), `^${remoteRef(base)}`];
  return paths(
    await git(repo, '-c', 'log.showRoot=true', 'log', '--no-show-signature', ...options, ...range),
  );
}

/** What the branch changes since it left the base, as a pull request shows it. */
export const branchDiff = (repo: string, branch: string, base: string) =>
  git(
    repo,
    ...[
      // Names as they are, to match them with those of the contents.
      '-c',
      'core.quotePath=false',
      'diff',
      '--no-ext-diff',
      '--no-textconv',
      '--no-color',
      '--src-prefix=a/',
      '--dst-prefix=b/',
    ],
    `${remoteRef(base)}...${localRef(branch)}`,
  );

/** Final version of the files the branch adds or changes. Null: binary or unreadable. */
export async function branchContents(
  repo: string,
  branch: string,
  base: string,
): Promise<{ path: string; text: string | null }[]> {
  const range = `${remoteRef(base)}...${localRef(branch)}`;
  const names = await git(
    repo,
    ...['diff', '--name-only', '-z', '--no-renames', '--diff-filter=d', range],
  );
  const files = [];
  for (const path of paths(names)) {
    const text = await git(repo, 'cat-file', 'blob', `${localRef(branch)}:${path}`).catch(
      () => null,
    );
    files.push({ path, text: text?.includes('\0') ? null : text });
  }
  return files;
}

/** Commits what the agent left uncommitted. Fails if it moved to another branch. */
export async function commitPending(path: string, branch: string, message: string): Promise<void> {
  const head = await git(path, 'rev-parse', '--symbolic-full-name', 'HEAD');
  if (head !== localRef(branch)) {
    throw new CommandError(`The agent left the worktree on "${head}" instead of ${branch}`);
  }
  if (await isClean(path)) return;
  await git(path, 'add', '--all');
  await git(path, 'commit', '--quiet', '-m', message);
}

/** Whether the branch has commits that are neither in the base nor in the remote branch. */
export async function hasNewWork(repo: string, branch: string, base: string): Promise<boolean> {
  const known = [`^${remoteRef(base)}`];
  if (await remoteTip(repo, branch)) known.push(`^${remoteRef(branch)}`);
  const count = await git(repo, 'rev-list', '--count', localRef(branch), ...known);
  return Number(count) > 0;
}

/** Tip of the branch if it is already pushed as is and has commits that are not in the base. */
export async function uploadedTip(
  repo: string,
  branch: string,
  base: string,
): Promise<string | null> {
  const tip = await localTip(repo, branch);
  if (!tip || tip !== (await remoteTip(repo, branch))) return null;
  const count = await git(repo, 'rev-list', '--count', tip, `^${remoteRef(base)}`);
  return Number(count) > 0 ? tip : null;
}

/** What the worktree contains, to know whether something changed it. Ignores the ignored files. */
export async function snapshot(path: string): Promise<string> {
  const parts = [
    ['rev-parse', '--symbolic-full-name', 'HEAD'],
    ['rev-parse', 'HEAD'],
    ['status', '--porcelain', '--untracked-files=all'],
    ['diff', '--no-ext-diff', '--binary', 'HEAD'],
  ];
  return (await Promise.all(parts.map((args) => git(path, ...args)))).join('\n');
}

/** Never forced, and only from an agent branch to the remote branch of the same name. */
export async function pushBranch(repo: string, branch: string): Promise<void> {
  assertAgentBranch(branch);
  const tip = await localTip(repo, branch);
  if (!tip) throw new CommandError(`${branch} no longer exists`);
  await git(repo, 'push', '--quiet', 'origin', `${tip}:${localRef(branch)}`);
  await git(repo, 'config', '--local', pushedKey(branch), tip);
}

export const listAgentBranches = async (repo: string): Promise<string[]> =>
  (await git(repo, 'for-each-ref', '--format=%(refname:lstrip=2)', 'refs/heads/agent/'))
    .split('\n')
    .filter((branch) => AGENT_BRANCH.test(branch));

/**
 * `gone`: it was pushed and the remote branch no longer exists. Requires a recent fetch.
 * A branch that was never pushed has no remote either, and must be kept.
 */
export async function goneState(
  repo: string,
  branch: string,
): Promise<'gone' | 'unpushed_commits' | 'keep'> {
  const pushed = await lastPushed(repo, branch);
  if (!pushed || (await remoteTip(repo, branch))) return 'keep';
  const tip = await localTip(repo, branch);
  if (!tip) return 'keep';
  return tip === pushed ? 'gone' : 'unpushed_commits';
}

/** Deletes a local branch and its worktree, only if the worktree is clean and inside `root`. */
export async function deleteLocal(repo: string, branch: string, root: string): Promise<void> {
  assertAgentBranch(branch);
  const tree = (await worktrees(repo)).find((item) => item.branch === branch);
  if (tree) {
    if (!existsSync(root) || !(await samePath(dirname(tree.path), root))) {
      throw new CommandError(`Its worktree ${tree.path} does not belong to this supervisor`);
    }
    if (!(await isClean(tree.path))) {
      throw new CommandError(`Its worktree ${tree.path} has uncommitted changes`);
    }
    await git(repo, 'worktree', 'remove', tree.path);
  }
  await git(repo, 'branch', '--quiet', '-D', '--', branch);
}
