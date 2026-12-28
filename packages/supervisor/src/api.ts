import { ApiError, type AshlarClient, UnreachableError } from '@ashlar/mcp';
import type {
  Board,
  BoardSummary,
  CleanupItem,
  CleanupResultInput,
  Comment,
  Identity,
  Task,
  TaskPage,
} from '@ashlar/shared';

/** The operations the supervisor needs. They are the same ones the MCP tools use. */
export class Api {
  constructor(private readonly client: AshlarClient) {}

  whoami = () => this.client.get<Identity>('/me');
  boards = () => this.client.get<BoardSummary[]>('/boards');
  task = (key: string) => this.client.get<Task>(`/tasks/${key}`);
  comments = (key: string) => this.client.get<Comment[]>(`/tasks/${key}/comments`);
  comment = (key: string, body: string) => this.client.post(`/tasks/${key}/comments`, { body });
  claim = (key: string) => this.client.post<Task>(`/tasks/${key}/claim`);
  release = (key: string) => this.client.post<Task>(`/tasks/${key}/release`);
  setBranch = (key: string, changes: { branch?: string; prUrl?: string }) =>
    this.client.put<Task>(`/tasks/${key}/branch`, changes);
  cleanupDue = () => this.client.get<CleanupItem[]>('/cleanup/due');
  reportCleanup = (key: string, result: CleanupResultInput) =>
    this.client.post(`/tasks/${key}/cleanup-result`, result);

  /** Tasks to do that are assigned to the agent, in manual order. */
  async todo(agent: string) {
    const query = new URLSearchParams({ assignee: agent, category: 'todo', limit: '500' });
    return (await this.client.get<TaskPage>(`/tasks?${query}`)).items;
  }

  /**
   * Statuses can be renamed, so the target is the first one of the review category. False if
   * the board has none: that category is optional.
   */
  async moveToReview(task: Task): Promise<boolean> {
    const board = await this.client.get<Board>(`/boards/${task.board}`);
    const review = board.statuses.find((status) => status.category === 'review');
    if (!review) return false;
    await this.client.post(`/tasks/${task.key}/move`, { status: review.id });
    return true;
  }

  /**
   * Moves the task to the first blocked status and keeps its assignee. False if the board has
   * none: that category is optional. Fails if the task changed after it was read.
   */
  block = (task: Task) => this.#moveTo('blocked', task);

  /** Back to "to do", still assigned: unlike a released task, it will be taken again. */
  postpone = (task: Task) => this.#moveTo('todo', task);

  async #moveTo(
    category: 'blocked' | 'todo',
    { key, board: boardKey, version }: Task,
  ): Promise<boolean> {
    const board = await this.client.get<Board>(`/boards/${boardKey}`);
    const target = board.statuses.find((status) => status.category === category);
    if (!target) return false;
    await this.client.patch(`/tasks/${key}`, { status: target.id, version });
    return true;
  }
}

/**
 * The task was deleted, or someone else has it now: there is nothing left to do with it.
 * A version conflict only says that something changed: read the task again to know what.
 */
export const isLost = (error: unknown) =>
  error instanceof ApiError &&
  (error.status === 404 || (error.status === 409 && error.code !== 'version_conflict'));

/** The server understood the request and rejected it, as opposed to being unreachable. */
export const isRejected = (error: unknown) =>
  error instanceof ApiError &&
  error.status >= 400 &&
  error.status < 500 &&
  ![401, 408, 429].includes(error.status);

/** It affects all the tasks and ends on its own, or when a person fixes the key. */
export const isOutage = (error: unknown) =>
  error instanceof UnreachableError ||
  (error instanceof ApiError && (error.status > 500 || [401, 408, 429].includes(error.status)));
