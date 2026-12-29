import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The task in progress, so that a restart can finish or give back what was half done. */
export interface TaskState {
  /**
   * claiming: the claim may not have reached the server. running: the agent is working.
   * publishing: the work is committed. returning: it failed and the task must be given back.
   * planned: the plan is ready to be published. reviewing: another agent checks the committed
   * work. fixing: the agent corrects what the review asked for.
   * postponing: there is no quota or session, and the task goes back to "to do" for later.
   */
  phase:
    | 'claiming'
    | 'running'
    | 'publishing'
    | 'returning'
    | 'planned'
    | 'reviewing'
    | 'fixing'
    | 'postponing';
  task: string;
  title: string;
  branch: string;
  base: string;
  repo: string;
  worktree: string;
  /** Failed attempts in a row of `failedIn`. Outages do not count. */
  attempts: number;
  /** Phase and round that `attempts` belongs to: in any other, the count starts again. */
  failedIn?: string;
  reason?: string;
  /** Given back without a confirmed claim, so it may still be in "to do". */
  unclaimed?: boolean;
  commented?: boolean;
  /** Comment waiting to be published, such as the final answer of the agent. */
  report?: string;
  reported?: boolean;
  /** Session of the agent that implemented the task, to continue it. */
  sessionId?: string;
  /** Last answer of the agent, for the reviewer. */
  answer?: string;
  /** Corrections already made. */
  round?: number;
  /** Failed attempts of the current review. */
  reviewFailures?: number;
  /** What the last review asked for. */
  requests?: string;
  /** The commit that was approved: nothing else can be published. */
  approvedTip?: string;
  /** What the pull request says about the review. */
  reviewNote?: string;
  /** Published without a review because the change is too big for it. */
  unreviewed?: boolean;
}

/** Until when something must not be tried again, and how many times in a row it has failed. */
export interface Wait {
  until: number;
  failures: number;
}

/** Key of the wait that affects all the tasks: no quota or no session. */
export const EVERY_TASK = '*';

export class Store {
  readonly #task: string;
  readonly #waits: string;
  readonly #cleanup: string;

  constructor(readonly dir: string) {
    mkdirSync(this.logs, { recursive: true, mode: 0o700 });
    mkdirSync(this.worktrees, { recursive: true, mode: 0o700 });
    this.#task = join(dir, 'task.json');
    this.#waits = join(dir, 'waits.json');
    this.#cleanup = join(dir, 'last-cleanup');
  }

  get logs() {
    return join(this.dir, 'logs');
  }
  get worktrees() {
    return join(this.dir, 'worktrees');
  }

  load(): TaskState | null {
    const text = read(this.#task);
    return text === null ? null : (JSON.parse(text) as TaskState);
  }
  save(state: TaskState): void {
    write(this.#task, JSON.stringify(state, null, 2));
  }
  clear(): void {
    rmSync(this.#task, { force: true });
  }

  get waits(): Record<string, Wait> {
    const text = read(this.#waits);
    return text === null ? {} : (JSON.parse(text) as Record<string, Wait>);
  }
  set waits(waits: Record<string, Wait>) {
    write(this.#waits, JSON.stringify(waits, null, 2));
  }
  clearWaits(...keys: string[]): void {
    const { waits } = this;
    if (!keys.some((key) => key in waits)) return;
    for (const key of keys) delete waits[key];
    this.waits = waits;
  }

  get lastCleanup(): string | null {
    return read(this.#cleanup);
  }
  set lastCleanup(day: string) {
    write(this.#cleanup, day);
  }
}

function read(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

/** Through a temporary file: a power cut must not leave half a file. */
function write(path: string, text: string): void {
  writeFileSync(`${path}.tmp`, text, { mode: 0o600 });
  renameSync(`${path}.tmp`, path);
}
