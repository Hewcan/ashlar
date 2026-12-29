import { AshlarClient } from '@ashlar/mcp';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { onTestFinished } from 'vitest';
import type { AgentOptions } from '../src/agents.ts';
import { Api } from '../src/api.ts';
import type { Config } from '../src/config.ts';
import type { PullRequest } from '../src/github.ts';
import type { Deps } from '../src/deps.ts';
import { Store } from '../src/state.ts';

export const sh = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function tempDir(): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'ashlar-supervisor-')));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  return dir;
}

/** A clone with one commit on main, and its bare remote. */
export function gitFixture() {
  const dir = tempDir();
  const remote = join(dir, 'remote.git');
  const repo = join(dir, 'repo');
  sh(dir, 'init', '--quiet', '--bare', '-b', 'main', remote);
  sh(dir, 'clone', '--quiet', remote, repo);
  sh(repo, 'config', 'user.name', 'Test');
  sh(repo, 'config', 'user.email', 'test@example.com');
  sh(repo, 'checkout', '--quiet', '-B', 'main');
  writeFileSync(join(repo, 'README.md'), 'hola\n');
  sh(repo, 'add', '.');
  sh(repo, 'commit', '--quiet', '-m', 'init');
  sh(repo, 'push', '--quiet', 'origin', 'main');
  return { dir, remote, repo };
}

interface FakeTask {
  key: string;
  board: string;
  title: string;
  description: string;
  priority: string;
  branch: string | null;
  prUrl: string | null;
  version: number;
  status: { name: string; category: string };
  assignee: { type: string; slug: string; name: string } | null;
  labels: { name: string }[];
}

const STATUSES = ['todo', 'blocked', 'in_progress', 'review', 'done'].map((category) => ({
  id: `status-${category}`,
  name: category,
  category,
}));

const AGENT = { type: 'agent', name: 'Claude Code' };

export const statusOf = (category: string) =>
  STATUSES.find((status) => status.category === category)!;

/** In-memory version of the endpoints the supervisor uses. */
export class FakeServer {
  tasks: FakeTask[] = [];
  comments: { key: string; body: string; author?: { type: string; name: string } }[] = [];
  due: Record<string, unknown>[] = [];
  results: Record<string, unknown>[] = [];
  calls: string[] = [];
  /** Answers with this error to the matching calls. */
  failures: { match: RegExp; status: number; code?: string }[] = [];
  offline = false;
  statuses = STATUSES;

  constructor(readonly repo: string) {}

  addTask(key: string, title: string, changes: Partial<FakeTask> = {}): FakeTask {
    const task: FakeTask = {
      key,
      board: 'WEB',
      title,
      description: '',
      priority: 'medium',
      branch: null,
      prUrl: null,
      version: 1,
      status: statusOf('todo'),
      assignee: { type: 'agent', slug: 'claude-code', name: 'Claude Code' },
      labels: [],
      ...changes,
    };
    this.tasks.push(task);
    return task;
  }

  api = () =>
    new Api(
      new AshlarClient('https://api.test', 'ash_test', async (url, init) => {
        if (this.offline) throw new Error('offline');
        const { pathname, searchParams } = new URL(url);
        const path = pathname.replace('/api/v1', '');
        const call = `${init.method} ${path}`;
        this.calls.push(call);
        const failure = this.failures.find(({ match }) => match.test(call));
        if (failure) {
          const { status, code = 'error' } = failure;
          return Response.json({ code, title: code }, { status });
        }
        const body = init.body ? JSON.parse(init.body as string) : {};
        return Response.json(this.#answer(call, path.split('/')[2] ?? '', searchParams, body));
      }),
    );

  #answer(
    call: string,
    key: string,
    query: URLSearchParams,
    body: Record<string, string>,
  ): unknown {
    const board = {
      key: 'WEB',
      repoPath: this.repo,
      defaultBranch: 'main',
      statuses: this.statuses,
    };
    if (call === 'GET /me') return { agent: 'claude-code' };
    if (call === 'GET /boards') return [board];
    if (call === 'GET /boards/WEB') return board;
    if (call === 'GET /cleanup/due') return this.due;
    if (call === 'GET /tasks') {
      const items = this.tasks.filter(
        (task) =>
          task.status.category === query.get('category') &&
          task.assignee?.slug === query.get('assignee'),
      );
      return { items: structuredClone(items), total: items.length, nextCursor: null };
    }
    const task = this.tasks.find((item) => item.key === key)!;
    switch (call.replace(key, ':key')) {
      case 'GET /tasks/:key':
        return task;
      case 'PATCH /tasks/:key':
        if (Number(body.version) !== task.version) throw new Error('version_conflict');
        task.status = STATUSES.find(({ id }) => id === body.status)!;
        task.version++;
        return task;
      case 'POST /tasks/:key/claim':
        task.status = statusOf('in_progress');
        return task;
      case 'POST /tasks/:key/release':
        Object.assign(task, { status: statusOf('todo'), assignee: null });
        return task;
      case 'PUT /tasks/:key/branch':
        return Object.assign(task, body);
      case 'POST /tasks/:key/move':
        task.status = STATUSES.find(({ id }) => id === body.status)!;
        return task;
      case 'GET /tasks/:key/comments':
        return this.comments
          .filter((comment) => comment.key === key)
          .map(({ body: text, author }) => ({ body: text, author: author ?? AGENT }));
      case 'POST /tasks/:key/comments':
        this.comments.push({ key, body: body.body! });
        return { id: '1' };
      case 'POST /tasks/:key/cleanup-result':
        this.results.push({ task: key, ...body });
        return {};
    }
    throw new Error(`Unexpected call: ${call}`);
  }
}

export const testConfig = (changes: Partial<Config> = {}): Config => ({
  url: 'https://api.test',
  apiKey: 'ash_test',
  agent: 'claude-code',
  cli: 'claude',
  bin: 'claude',
  extraArgs: [],
  skipPermissions: false,
  allowedCommands: ['git status', 'npm test'],
  report: false,
  review: false,
  fallback: false,
  quotaWaitMs: 3_600_000,
  reviewRounds: 2,
  reviewMaxParts: 5,
  reviewTimeoutMs: 30_000,
  antigravityBin: 'agy',
  pollMs: 10,
  timeoutMs: 30_000,
  cleanupTime: '03:30',
  logRetentionDays: 30,
  dataDir: '',
  ...changes,
});

/** Everything `step` needs. The agent is a Node script that runs in the worktree. */
export function setup() {
  const fixture = gitFixture();
  const server = new FakeServer(fixture.repo);
  const store = new Store(join(fixture.dir, 'data'));
  const stop = new AbortController();
  const pullRequests: PullRequest[] = [];
  const events: { event: string; [field: string]: unknown }[] = [];
  const agent = {
    script: `require('fs').writeFileSync('new.txt', 'x')`,
    prompts: [] as string[],
    options: [] as AgentOptions[],
  };
  const reviewer = { scripts: [] as string[], messages: [] as string[] };
  const deps: Deps = {
    config: testConfig({ dataDir: store.dir }),
    api: server.api(),
    store,
    log: (level, event, fields) => events.push({ level, event, ...fields }),
    signal: stop.signal,
    command: (prompt, options = {}) => {
      agent.prompts.push(prompt);
      agent.options.push(options);
      return { file: process.execPath, args: ['-e', agent.script], input: prompt };
    },
    reviewCommand: (message) => {
      reviewer.messages.push(message);
      const script = reviewer.scripts.shift() ?? 'process.exit(9)';
      return { file: process.execPath, args: ['-e', script], input: message };
    },
    hasPullRequest: async (_repo, branch) => pullRequests.some((pr) => pr.branch === branch),
    openPullRequest: async (_repo, pr) => {
      pullRequests.push(pr);
      return `https://github.com/x/y/pull/${pullRequests.length}`;
    },
  };
  const remoteBranches = () =>
    sh(fixture.remote, 'for-each-ref', '--format=%(refname:short)').split('\n');
  return {
    ...fixture,
    server,
    store,
    stop,
    pullRequests,
    events,
    agent,
    reviewer,
    deps,
    remoteBranches,
  };
}
