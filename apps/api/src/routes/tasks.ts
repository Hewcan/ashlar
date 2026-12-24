import {
  activitySchema,
  commentInputSchema,
  commentSchema,
  okSchema,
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
      return service.taskDetails(db, task.id);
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
      schema: {
        tags: ['tasks'],
        summary: 'Delete a task',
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
