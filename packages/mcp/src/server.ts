import {
  type Board,
  type BoardSummary,
  type CleanupItem,
  type CleanupResult,
  cleanupResultInputSchema,
  type Comment,
  type Identity,
  type Sprint,
  type SprintSummary,
  PRIORITIES,
  STATUS_CATEGORIES,
  type Task,
  taskBranchSchema,
  taskCreateSchema,
  type TaskPage,
  type TaskSummary,
  taskUpdateSchema,
} from '@ashlar/shared';
import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { AshlarClient } from './client.ts';

const INSTRUCTIONS = `Ashlar is the user's task manager. Typical flow for an agent:
1. list_tasks with your board and category "todo" to find work.
2. claim_task before starting: it assigns the task to you and moves it to "in progress". If it answers already_claimed, choose another task.
3. set_task_branch when you create the branch, and again with the pull request URL.
4. comment_task with progress or questions, and move_task to the review status when you finish.
Ashlar never runs git: it only stores what you report.`;

const task = z.string().describe('Task key, such as WEB-12');
const board = z.string().describe('Board key, such as WEB');

/** Lists stay small on purpose: they go straight into the model's context. */
const brief = (item: TaskSummary) => ({
  key: item.key,
  title: item.title,
  status: item.status.name,
  category: item.status.category,
  priority: item.priority,
  labels: item.labels.map((label) => label.name),
  assignee: item.assignee?.slug ?? null,
  estimate: item.estimate,
  sprint: item.sprint?.name ?? null,
  branch: item.branch,
  prUrl: item.prUrl,
  updatedAt: item.updatedAt,
});

const detailed = (item: Task) => ({
  ...brief(item),
  // Not in brief: a fresh version without the description would let a stale one overwrite it.
  version: item.version,
  description: item.description,
  suggestedBranch: item.suggestedBranch,
  mergeStatus: item.mergeStatus,
  createdAt: item.createdAt,
  doneAt: item.doneAt,
});

const respond = (value: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(value) }],
});

const pathOf = (key: string) => `/tasks/${encodeURIComponent(key)}`;

function queryOf(values: Record<string, unknown>): string {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) continue;
    query.set(name, Array.isArray(value) ? value.join(',') : String(value));
  }
  return query.size ? `?${query}` : '';
}

const readOnly = { annotations: { readOnlyHint: true } };
const writes = { annotations: { readOnlyHint: false, destructiveHint: false } };

export function buildServer(client: AshlarClient): McpServer {
  const server = new McpServer(
    { name: 'ashlar', version: '1.0.0' },
    { instructions: INSTRUCTIONS },
  );

  server.registerTool(
    'whoami',
    { ...readOnly, description: 'Agent and permissions of the current API key.' },
    async () => respond(await client.get<Identity>('/me')),
  );

  server.registerTool(
    'list_boards',
    { ...readOnly, description: 'Boards you can access, with their agent and repository.' },
    async () => {
      const boards = await client.get<BoardSummary[]>('/boards');
      return respond(
        boards
          .filter((item) => !item.archived)
          .map(({ key, name, agent, repoPath, remoteUrl, defaultBranch, openTasks }) => ({
            key,
            name,
            agent: agent?.slug ?? null,
            repoPath,
            remoteUrl,
            defaultBranch,
            openTasks,
          })),
      );
    },
  );

  server.registerTool(
    'get_board',
    {
      ...readOnly,
      description: 'Settings of a board, including its statuses in order and its labels.',
      inputSchema: z.object({ board }),
    },
    async (input) => {
      const item = await client.get<Board>(`/boards/${encodeURIComponent(input.board)}`);
      return respond({
        key: item.key,
        name: item.name,
        description: item.description,
        agent: item.agent?.slug ?? null,
        repoPath: item.repoPath,
        remoteUrl: item.remoteUrl,
        defaultBranch: item.defaultBranch,
        branchTemplate: item.branchTemplate,
        statuses: item.statuses.map(({ name, category }) => ({ name, category })),
        labels: item.labels.map(({ name }) => name),
      });
    },
  );

  server.registerTool(
    'list_tasks',
    {
      ...readOnly,
      description: 'Search tasks. Without filters it returns every task you can see.',
      inputSchema: z.object({
        board: board.optional(),
        category: z.array(z.enum(STATUS_CATEGORIES)).optional().describe('Status categories'),
        status: z.array(z.string()).optional().describe('Status names'),
        assignee: z
          .string()
          .optional()
          .describe('Agent slug, "user" for the person, or "none" for unassigned'),
        priority: z.array(z.enum(PRIORITIES)).optional(),
        label: z.array(z.string()).optional(),
        sprint: z.string().optional().describe('"active", "next", "none" or a sprint id'),
        q: z.string().optional().describe('Text in the key, title or description'),
        limit: z.number().int().min(1).max(100).default(30),
        cursor: z.string().optional().describe('nextCursor of the previous answer'),
      }),
    },
    async (input) => {
      const page = await client.get<TaskPage>(`/tasks${queryOf(input)}`);
      return respond({ ...page, items: page.items.map(brief) });
    },
  );

  server.registerTool(
    'get_task',
    {
      ...readOnly,
      description: 'A task with its full description and comments.',
      inputSchema: z.object({ task }),
    },
    async (input) => {
      const [item, comments] = await Promise.all([
        client.get<Task>(pathOf(input.task)),
        client.get<Comment[]>(`${pathOf(input.task)}/comments`),
      ]);
      return respond({
        ...detailed(item),
        comments: comments.map(({ author, body, createdAt }) => ({
          author: author.name,
          body,
          createdAt,
        })),
      });
    },
  );

  server.registerTool(
    'create_task',
    { ...writes, description: 'Create a task.', inputSchema: taskCreateSchema },
    async (input) => respond(detailed(await client.post<Task>('/tasks', input))),
  );

  server.registerTool(
    'update_task',
    {
      ...writes,
      description:
        'Change fields of a task. Only the ones you send are modified. Fails with ' +
        'version_conflict if the task changed since you read it: call get_task again and ' +
        'redo your change on top of the current content.',
      inputSchema: taskUpdateSchema.omit({ status: true }).extend({
        task,
        version: z.number().int().describe('As returned by get_task or claim_task'),
      }),
    },
    async ({ task: key, ...changes }) =>
      respond(detailed(await client.patch<Task>(pathOf(key), changes))),
  );

  server.registerTool(
    'move_task',
    {
      ...writes,
      description: 'Move a task to another status of its board.',
      inputSchema: z.object({ task, status: z.string().describe('Status name, as in get_board') }),
    },
    async (input) =>
      respond(
        brief(await client.post<Task>(`${pathOf(input.task)}/move`, { status: input.status })),
      ),
  );

  server.registerTool(
    'comment_task',
    {
      ...writes,
      description: 'Add a Markdown comment to a task.',
      inputSchema: z.object({ task, body: z.string().min(1) }),
    },
    async (input) => {
      const { id } = await client.post<Comment>(`${pathOf(input.task)}/comments`, {
        body: input.body,
      });
      return respond({ ok: true, id });
    },
  );

  server.registerTool(
    'claim_task',
    {
      ...writes,
      description:
        'Take a task atomically: assigns it to you and moves it to "in progress". ' +
        'Fails with already_claimed if someone else has it.',
      inputSchema: z.object({ task }),
    },
    async (input) => respond(detailed(await client.post<Task>(`${pathOf(input.task)}/claim`))),
  );

  server.registerTool(
    'release_task',
    {
      ...writes,
      description: 'Give back a task you claimed and will not finish.',
      inputSchema: z.object({ task }),
    },
    async (input) => respond(brief(await client.post<Task>(`${pathOf(input.task)}/release`))),
  );

  server.registerTool(
    'set_task_branch',
    {
      ...writes,
      description: 'Record the branch, the pull request URL or whether the branch is merged.',
      inputSchema: taskBranchSchema.extend({ task }),
    },
    async ({ task: key, ...changes }) =>
      respond(brief(await client.put<Task>(`${pathOf(key)}/branch`, changes))),
  );

  server.registerTool(
    'list_sprints',
    {
      ...readOnly,
      description: 'Weekly sprints of a board: active, planned and closed, newest first.',
      inputSchema: z.object({ board, limit: z.number().int().min(1).max(50).default(10) }),
    },
    async (input) => {
      const path = `/boards/${encodeURIComponent(input.board)}/sprints`;
      return respond(await client.get<Sprint[]>(`${path}${queryOf({ limit: input.limit })}`));
    },
  );

  server.registerTool(
    'get_sprint',
    {
      ...readOnly,
      description: 'Progress and tasks of a sprint.',
      inputSchema: z.object({
        board,
        sprint: z.string().default('active').describe('"active", "next" or a sprint id'),
      }),
    },
    async (input) => {
      const path = `/boards/${encodeURIComponent(input.board)}/sprints`;
      return respond(
        await client.get<SprintSummary>(`${path}/${encodeURIComponent(input.sprint)}`),
      );
    },
  );

  server.registerTool(
    'list_branch_cleanup',
    {
      ...readOnly,
      description:
        'Branches of finished tasks waiting to be cleaned up. Follow "action": "delete"; ' +
        '"verify" means delete it only if you check that it is merged; "report_only" means ' +
        'never delete it.',
      inputSchema: z.object({ board: board.optional() }),
    },
    async (input) => respond(await client.get<CleanupItem[]>(`/cleanup/due${queryOf(input)}`)),
  );

  server.registerTool(
    'report_branch_cleanup',
    {
      ...writes,
      description: 'Record what happened with the branch of a finished task.',
      inputSchema: cleanupResultInputSchema.extend({ task }),
    },
    async ({ task: key, ...result }) =>
      respond(await client.post<CleanupResult>(`${pathOf(key)}/cleanup-result`, result)),
  );

  return server;
}
