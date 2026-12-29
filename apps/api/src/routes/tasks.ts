import {
  activitySchema,
  commentInputSchema,
  commentSchema,
  okSchema,
  taskBranchSchema,
  taskCreateSchema,
  taskKeySchema,
  taskMoveSchema,
  taskPageSchema,
  taskQuerySchema,
  taskSchema,
  taskUpdateSchema,
} from '@ashlar/shared';
import { z } from 'zod';
import type { App, AppDeps } from '../app.ts';
import { taskDetails } from '../services/task-view.ts';
import * as service from '../services/tasks.ts';

const taskParams = z.object({ key: taskKeySchema });
const commentParams = taskParams.extend({ id: z.uuid() });
const ok = { ok: true as const };

export async function taskRoutes(app: App, { db }: AppDeps): Promise<void> {
  app.get(
    '/tasks',
    {
      schema: {
        tags: ['tasks'],
        summary: 'Search tasks',
        querystring: taskQuerySchema,
        response: { 200: taskPageSchema },
      },
    },
    (request) => service.listTasks(db, request.principal!, request.query),
  );
  app.post(
    '/tasks',
    {
      schema: {
        tags: ['tasks'],
        summary: 'Create a task',
        body: taskCreateSchema,
        response: { 201: taskSchema },
      },
    },
    async (request, reply) =>
      reply.status(201).send(await service.createTask(db, request.principal!, request.body)),
  );
  app.get(
    '/tasks/:key',
    {
      schema: {
        tags: ['tasks'],
        summary: 'Get a task',
        params: taskParams,
        response: { 200: taskSchema },
      },
    },
    async (request) => {
      const { task } = await service.getTask(db, request.principal!, request.params.key, 'read');
      return taskDetails(db, task.id);
    },
  );
  app.patch(
    '/tasks/:key',
    {
      schema: {
        tags: ['tasks'],
        summary: 'Update a task',
        params: taskParams,
        body: taskUpdateSchema,
        response: { 200: taskSchema },
      },
    },
    (request) => service.updateTask(db, request.principal!, request.params.key, request.body),
  );
  app.delete(
    '/tasks/:key',
    {
      config: { audit: 'task.delete' },
      schema: {
        tags: ['tasks'],
        summary: 'Move a task to the trash',
        params: taskParams,
        response: { 200: okSchema },
      },
    },
    async (request) => {
      await service.deleteTask(db, request.principal!, request.params.key);
      return ok;
    },
  );
  app.post(
    '/tasks/:key/restore',
    {
      config: { audit: 'task.restore' },
      schema: {
        tags: ['tasks'],
        summary: 'Take a task out of the trash',
        params: taskParams,
        response: { 200: taskSchema },
      },
    },
    (request) => service.restoreTask(db, request.principal!, request.params.key),
  );
  app.post(
    '/tasks/:key/move',
    {
      schema: {
        tags: ['tasks'],
        summary: 'Change the status and position of a task',
        description: 'Without `before` or `after` the task goes to the end.',
        params: taskParams,
        body: taskMoveSchema,
        response: { 200: taskSchema },
      },
    },
    (request) => service.moveTask(db, request.principal!, request.params.key, request.body),
  );

  app.post(
    '/tasks/:key/claim',
    {
      schema: {
        tags: ['tasks'],
        summary: 'Claim a task',
        description:
          'Atomically assigns the task to the agent of the API key and moves it to "in progress". ' +
          'Answers 409 `already_claimed` with the current `holder` if someone else has it, ' +
          'and `not_claimable` if the task is blocked, in review or done.',
        params: taskParams,
        response: { 200: taskSchema },
      },
    },
    (request) => service.claimTask(db, request.principal!, request.params.key),
  );
  app.post(
    '/tasks/:key/release',
    {
      schema: {
        tags: ['tasks'],
        summary: 'Give back a claimed task',
        params: taskParams,
        response: { 200: taskSchema },
      },
    },
    (request) => service.releaseTask(db, request.principal!, request.params.key),
  );
  app.put(
    '/tasks/:key/branch',
    {
      schema: {
        tags: ['tasks'],
        summary: 'Record the branch, pull request and merge status',
        params: taskParams,
        body: taskBranchSchema,
        response: { 200: taskSchema },
      },
    },
    (request) => service.updateTask(db, request.principal!, request.params.key, request.body),
  );

  app.get(
    '/tasks/:key/comments',
    {
      schema: {
        tags: ['comments'],
        summary: 'List comments, oldest first',
        params: taskParams,
        response: { 200: z.array(commentSchema) },
      },
    },
    (request) => service.listComments(db, request.principal!, request.params.key),
  );
  app.post(
    '/tasks/:key/comments',
    {
      schema: {
        tags: ['comments'],
        summary: 'Add a comment',
        params: taskParams,
        body: commentInputSchema,
        response: { 201: commentSchema },
      },
    },
    async (request, reply) => {
      const { principal, params, body } = request;
      return reply
        .status(201)
        .send(await service.addComment(db, principal!, params.key, body.body));
    },
  );
  app.patch(
    '/tasks/:key/comments/:id',
    {
      schema: {
        tags: ['comments'],
        summary: 'Edit a comment',
        params: commentParams,
        body: commentInputSchema,
        response: { 200: commentSchema },
      },
    },
    ({ principal, params, body }) =>
      service.editComment(db, principal!, params.key, params.id, body.body),
  );
  app.delete(
    '/tasks/:key/comments/:id',
    {
      schema: {
        tags: ['comments'],
        summary: 'Delete a comment',
        params: commentParams,
        response: { 200: okSchema },
      },
    },
    async ({ principal, params }) => {
      await service.deleteComment(db, principal!, params.key, params.id);
      return ok;
    },
  );
  app.get(
    '/tasks/:key/activity',
    {
      schema: {
        tags: ['tasks'],
        summary: 'History of a task, newest first',
        params: taskParams,
        response: { 200: z.array(activitySchema) },
      },
    },
    (request) => service.listActivity(db, request.principal!, request.params.key),
  );
}
