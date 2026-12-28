import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The task in progress, so that a restart can finish or give back what was half done. */
export interface TaskState {
  /**
   * claiming: the claim may not have reached the server. running: the agent is working.
   * publishing: the work is committed. returning: it failed and the task must be given back.
   * planned: the plan is ready to be published. reviewing: another agent checks the committed
   * work. fixing: the agent corrects what the review asked for.
   */
  phase: 'claiming' | 'running' | 'publishing' | 'returning' | 'planned' | 'reviewing' | 'fixing';
  task: string;
  title: string;
  branch: string;
  base: string;
  repo: string;
  worktree: string;
  /** Failed attempts to push or open the pull request. */
  attempts: number;
  reason?: string;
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
}

export class Store {
  readonly #task: string;
  readonly #cleanup: string;

  constructor(readonly dir: string) {
    mkdirSync(this.logs, { recursive: true, mode: 0o700 });
    mkdirSync(this.worktrees, { recursive: true, mode: 0o700 });
    this.#task = join(dir, 'task.json');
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
