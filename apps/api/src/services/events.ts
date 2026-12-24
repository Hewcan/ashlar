import type { Comment, DeliveryEvent, Task, WebhookEvent } from '@ashlar/shared';
import { and, eq } from 'drizzle-orm';
import type { Executor, Tx } from '../db/client.ts';
import {
  agents,
  boards,
  type Change,
  webhookDeliveries,
  webhookRules,
  webhooks,
} from '../db/schema.ts';
import type { Principal } from '../lib/access.ts';
import { randomToken } from '../lib/crypto.ts';
import { notFound } from '../lib/errors.ts';

interface StatusRef {
  id: string;
  name: string;
  category: string;
}

export interface AppEvent {
  type: DeliveryEvent;
  boardId: string;
  task?: Task;
  from?: StatusRef;
  to?: StatusRef;
  changes?: Change[];
  comment?: Comment;
  /** Event-specific content, added to the payload as is. */
  extra?: Record<string, unknown>;
}

/** Public addresses, set once at start-up, that payloads use to link back to the app. */
let links = { web: '', api: '' };
export function configureLinks(web: string, api: string): void {
  links = { web: web.replace(/\/+$/, ''), api: api.replace(/\/+$/, '') };
}

async function boardContext(db: Executor, boardId: string) {
  const [row] = await db
    .select({ board: boards, agent: agents })
    .from(boards)
    .leftJoin(agents, eq(agents.id, boards.agentId))
    .where(eq(boards.id, boardId));
  if (!row) throw notFound('Board');
  const { board, agent } = row;
  return {
    key: board.key,
    name: board.name,
    agent: agent?.slug ?? null,
    repoPath: board.repoPath,
    remoteUrl: board.remoteUrl,
    defaultBranch: board.defaultBranch,
    timezone: board.timezone,
  };
}

const statusRef = ({ id, name, category }: StatusRef) => ({ id, name, category });

/** Exact text to sign and send for an event. */
export async function buildPayload(db: Executor, principal: Principal, event: AppEvent) {
  const id = `evt_${randomToken(16)}`;
  const board = await boardContext(db, event.boardId);
  const { task } = event;
  const body = JSON.stringify({
    id,
    type: event.type,
    occurredAt: new Date().toISOString(),
    actor: principal.actor,
    board,
    ...(task && {
      task: {
        key: task.key,
        title: task.title,
        description: task.description,
        status: statusRef(task.status),
        priority: task.priority,
        labels: task.labels.map((label) => label.name),
        assignee: task.assignee?.slug ?? null,
        estimate: task.estimate,
        branchName: task.branch ?? task.suggestedBranch,
        branch: task.branch,
        prUrl: task.prUrl,
        mergeStatus: task.mergeStatus,
        createdAt: task.createdAt,
        updatedAt: task.updatedAt,
        doneAt: task.doneAt,
      },
      links: {
        web: `${links.web}/b/${board.key}?task=${task.key}`,
        api: `${links.api}/api/v1/tasks/${task.key}`,
      },
    }),
    ...(event.from &&
      event.to && { change: { from: statusRef(event.from), to: statusRef(event.to) } }),
    ...(event.changes && { changes: event.changes }),
    ...(event.comment && { comment: event.comment }),
    ...event.extra,
  });
  return { id, body };
}

type Rule = typeof webhookRules.$inferSelect;

function matches(rule: Rule, event: AppEvent, principal: Principal): boolean {
  if (rule.ignoreApiKeyId && rule.ignoreApiKeyId === principal.apiKeyId) return false;
  if (rule.fromStatusId && rule.fromStatusId !== event.from?.id) return false;
  if (rule.toStatusId && rule.toStatusId !== event.to?.id) return false;
  if (rule.labelId && !event.task?.labels.some((label) => label.id === rule.labelId)) return false;
  if (rule.assignee && rule.assignee !== event.task?.assignee?.slug) return false;
  return true;
}

/**
 * Queues an event for every webhook with a matching rule. It runs inside the transaction of
 * the change, so an event exists if and only if the change was committed.
 */
export async function emit(
  tx: Tx,
  principal: Principal,
  event: AppEvent & { type: WebhookEvent },
): Promise<void> {
  const candidates = await tx
    .select({ rule: webhookRules })
    .from(webhookRules)
    .innerJoin(webhooks, eq(webhooks.id, webhookRules.webhookId))
    .where(
      and(
        eq(webhooks.boardId, event.boardId),
        eq(webhooks.active, true),
        eq(webhookRules.event, event.type),
      ),
    );
  const targets = new Set(
    candidates
      .filter(({ rule }) => matches(rule, event, principal))
      .map(({ rule }) => rule.webhookId),
  );
  if (targets.size === 0) return;
  const { id: eventId, body } = await buildPayload(tx, principal, event);
  await tx.insert(webhookDeliveries).values(
    [...targets].map((webhookId) => ({
      webhookId,
      boardId: event.boardId,
      eventId,
      event: event.type,
      taskKey: event.task?.key,
      body,
    })),
  );
}
