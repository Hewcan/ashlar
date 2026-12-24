import type {
  ApiKey,
  apiKeyCreateSchema,
  ApiKeySecret,
  apiKeyUpdateSchema,
  Scope,
} from '@ashlar/shared';
import { and, desc, eq, gt, inArray, isNull, or } from 'drizzle-orm';
import type { z } from 'zod';
import type { Db, Executor, Tx } from '../db/client.ts';
import { uniqueViolation } from '../db/errors.ts';
import { agents, apiKeyBoards, apiKeys, boards } from '../db/schema.ts';
import type { Principal } from '../lib/access.ts';
import { randomToken, sha256 } from '../lib/crypto.ts';
import { badRequest, conflict, notFound } from '../lib/errors.ts';
import { findAgent } from './boards.ts';

const USAGE_PRECISION_MS = 60_000;

function generateKey() {
  const secret = `ash_${randomToken()}`;
  return { secret, hash: sha256(secret), prefix: secret.slice(0, 10) };
}

async function load(db: Executor, id?: string): Promise<ApiKey[]> {
  const rows = await db
    .select({ key: apiKeys, agent: agents })
    .from(apiKeys)
    .leftJoin(agents, eq(agents.id, apiKeys.agentId))
    .where(id ? eq(apiKeys.id, id) : undefined)
    .orderBy(desc(apiKeys.createdAt));
  const grants = await db
    .select({ apiKeyId: apiKeyBoards.apiKeyId, board: boards.key, scope: apiKeyBoards.scope })
    .from(apiKeyBoards)
    .innerJoin(boards, eq(boards.id, apiKeyBoards.boardId))
    .orderBy(boards.key);
  return rows.map(({ key, agent }) => ({
    id: key.id,
    name: key.name,
    prefix: key.prefix,
    agent: agent && { id: agent.id, slug: agent.slug, name: agent.name },
    allBoards: key.allBoards,
    boards: grants
      .filter((grant) => grant.apiKeyId === key.id)
      .map(({ board, scope }) => ({ board, scope })),
    expiresAt: key.expiresAt?.toISOString() ?? null,
    lastUsedAt: key.lastUsedAt?.toISOString() ?? null,
    lastUsedIp: key.lastUsedIp,
    revokedAt: key.revokedAt?.toISOString() ?? null,
    createdAt: key.createdAt.toISOString(),
  }));
}

export const listKeys = (db: Db) => load(db);

async function getKey(db: Executor, id: string): Promise<ApiKey> {
  const [key] = await load(db, id);
  if (!key) throw notFound('API key');
  return key;
}

async function setGrants(tx: Tx, apiKeyId: string, grants: { board: string; scope: Scope }[]) {
  await tx.delete(apiKeyBoards).where(eq(apiKeyBoards.apiKeyId, apiKeyId));
  if (grants.length === 0) return;
  const scopes = new Map(grants.map(({ board, scope }) => [board.toUpperCase(), scope]));
  const rows = await tx
    .select({ id: boards.id, key: boards.key })
    .from(boards)
    .where(inArray(boards.key, [...scopes.keys()]));
  if (rows.length !== scopes.size) throw badRequest('unknown_board', 'Some boards do not exist');
  await tx
    .insert(apiKeyBoards)
    .values(rows.map((board) => ({ apiKeyId, boardId: board.id, scope: scopes.get(board.key)! })));
}

const dates = (expiresAt: string | null) => (expiresAt ? new Date(expiresAt) : null);

async function translateDuplicates<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (uniqueViolation(error) === 'api_keys_active_name_unique') {
      throw conflict('name_taken', 'Another active key has that name');
    }
    throw error;
  }
}

export function createKey(
  db: Db,
  input: z.output<typeof apiKeyCreateSchema>,
): Promise<ApiKeySecret> {
  return translateDuplicates(
    db.transaction(async (tx) => {
      const { secret, hash, prefix } = generateKey();
      const [row] = await tx
        .insert(apiKeys)
        .values({
          name: input.name,
          hash,
          prefix,
          agentId: input.agent ? (await findAgent(tx, input.agent)).id : null,
          allBoards: input.allBoards,
          expiresAt: dates(input.expiresAt),
        })
        .returning({ id: apiKeys.id });
      await setGrants(tx, row!.id, input.boards);
      return { secret, apiKey: await getKey(tx, row!.id) };
    }),
  );
}

function requireActive(key: ApiKey): void {
  if (key.revokedAt) throw conflict('key_revoked', 'The API key is revoked');
}

export function updateKey(
  db: Db,
  id: string,
  input: z.output<typeof apiKeyUpdateSchema>,
): Promise<ApiKey> {
  return translateDuplicates(
    db.transaction(async (tx) => {
      const current = await getKey(tx, id);
      requireActive(current);
      const next = { ...current, ...input };
      if (!next.allBoards && next.boards.length === 0) {
        throw badRequest('no_access', 'Grant access to at least one board');
      }
      const patch: Partial<typeof apiKeys.$inferInsert> = {
        name: next.name,
        allBoards: next.allBoards,
        expiresAt: dates(next.expiresAt),
      };
      if (input.agent !== undefined) {
        patch.agentId = input.agent ? (await findAgent(tx, input.agent)).id : null;
      }
      await tx.update(apiKeys).set(patch).where(eq(apiKeys.id, id));
      if (input.boards) await setGrants(tx, id, input.boards);
      return getKey(tx, id);
    }),
  );
}

export async function rotateKey(db: Db, id: string, graceHours: number): Promise<ApiKeySecret> {
  return db.transaction(async (tx) => {
    requireActive(await getKey(tx, id));
    const [current] = await tx.select().from(apiKeys).where(eq(apiKeys.id, id)).for('update');
    const { secret, hash, prefix } = generateKey();
    await tx
      .update(apiKeys)
      .set({
        hash,
        prefix,
        previousHash: graceHours > 0 ? current!.hash : null,
        previousExpiresAt: graceHours > 0 ? new Date(Date.now() + graceHours * 3_600_000) : null,
      })
      .where(eq(apiKeys.id, id));
    return { secret, apiKey: await getKey(tx, id) };
  });
}

export async function revokeKey(db: Db, id: string): Promise<ApiKey> {
  await getKey(db, id);
  await db
    .update(apiKeys)
    .set({ revokedAt: new Date(), previousHash: null, previousExpiresAt: null })
    .where(and(eq(apiKeys.id, id), isNull(apiKeys.revokedAt)));
  return getKey(db, id);
}

/** Resolves a presented key to its permissions, or undefined if it is not valid right now. */
export async function authenticateKey(
  db: Db,
  secret: string,
  ip: string,
): Promise<Principal | undefined> {
  const hash = sha256(secret);
  const now = new Date();
  const [row] = await db
    .select({ key: apiKeys, agent: agents })
    .from(apiKeys)
    .leftJoin(agents, eq(agents.id, apiKeys.agentId))
    .where(
      and(
        isNull(apiKeys.revokedAt),
        or(isNull(apiKeys.expiresAt), gt(apiKeys.expiresAt, now)),
        or(
          eq(apiKeys.hash, hash),
          and(eq(apiKeys.previousHash, hash), gt(apiKeys.previousExpiresAt, now)),
        ),
      ),
    );
  if (!row) return undefined;
  const { key, agent } = row;
  const isStale = !key.lastUsedAt || +now - +key.lastUsedAt > USAGE_PRECISION_MS;
  if (isStale || key.lastUsedIp !== ip) {
    await db.update(apiKeys).set({ lastUsedAt: now, lastUsedIp: ip }).where(eq(apiKeys.id, key.id));
  }
  const grants = await db.select().from(apiKeyBoards).where(eq(apiKeyBoards.apiKeyId, key.id));
  return {
    actor: agent ? { type: 'agent', name: agent.name } : { type: 'api_key', name: key.name },
    apiKeyId: key.id,
    agentId: agent?.id,
    allBoards: key.allBoards,
    boards: new Map(grants.map((grant) => [grant.boardId, grant.scope])),
  };
}
