import { ApiError, type AshlarClient } from '@ashlar/mcp';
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

  /** Statuses can be renamed, so the target is the first one of the review category. */
  async moveToReview(task: Task): Promise<void> {
    const board = await this.client.get<Board>(`/boards/${task.board}`);
    const review = board.statuses.find((status) => status.category === 'review');
    if (!review) throw new Error(`The board ${task.board} has no review status`);
    await this.client.post(`/tasks/${task.key}/move`, { status: review.id });
  }
}

/** The task was deleted, or someone else has it now: there is nothing left to do with it. */
export const isLost = (error: unknown) =>
  error instanceof ApiError && (error.status === 404 || error.status === 409);

/** The server understood the request and rejected it, as opposed to being unreachable. */
export const isRejected = (error: unknown) =>
  error instanceof ApiError &&
  error.status >= 400 &&
  error.status < 500 &&
  ![401, 408, 429].includes(error.status);
