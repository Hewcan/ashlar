import { type Exec, run } from './exec.ts';

export interface PullRequest {
  branch: string;
  base: string;
  title: string;
  body: string;
  /** Added as a comment if the pull request was already open, because its body is not changed. */
  warning?: string;
}

/**
 * Whether the branch has an open pull request, or a closed or merged one with this same tip.
 * An older one does not count: the branch may have been used again since.
 */
export async function hasPullRequest(
  repo: string,
  branch: string,
  tip: string,
  exec: Exec = run,
): Promise<boolean> {
  const listed = await exec(
    'gh',
    ['pr', 'list', '--head', branch, '--state', 'all', '--json', 'state,headRefOid'],
    repo,
  );
  const found = JSON.parse(listed || '[]') as { state: string; headRefOid: string }[];
  return found.some((pr) => pr.state === 'OPEN' || pr.headRefOid === tip);
}

/** Opens pull requests with the gh CLI. Merging them is always up to a person. */
export async function openPullRequest(
  repo: string,
  pr: PullRequest,
  exec: Exec = run,
): Promise<string> {
  const listed = await exec(
    'gh',
    ['pr', 'list', '--head', pr.branch, '--state', 'open', '--limit', '1', '--json', 'url,body'],
    repo,
  );
  const [open] = JSON.parse(listed || '[]') as { url: string; body: string }[];
  if (open) {
    // The body already has it if this is a second attempt to publish.
    if (pr.warning && !open.body.includes(pr.warning)) {
      await exec('gh', ['pr', 'comment', open.url, '--body', pr.warning], repo);
    }
    return open.url;
  }
  const output = await exec(
    'gh',
    [
      'pr',
      'create',
      '--head',
      pr.branch,
      '--base',
      pr.base,
      '--title',
      pr.title,
      '--body',
      pr.body,
    ],
    repo,
  );
  const url = output.split('\n').at(-1)?.trim() ?? '';
  if (!/^https:\/\/\S+$/.test(url)) throw new Error(`gh did not return the URL: ${output}`);
  return url;
}
