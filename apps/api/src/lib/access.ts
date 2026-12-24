import type { Actor, Scope } from '@ashlar/shared';
import { forbidden, notFound } from './errors.ts';

export type { Scope };
const LEVEL: Record<Scope, number> = { read: 1, write: 2, admin: 3 };

export interface Principal {
  actor: Actor;
  /** Agent this API key belongs to, if any. */
  agentId?: string;
  /** Set when the caller authenticated with an API key. */
  apiKeyId?: string;
  /** Scope on every board, present and future. */
  allBoards: Scope | null;
  /** Scope per board id. It takes precedence over `allBoards`. */
  boards: Map<string, Scope>;
}

const scopeOn = (principal: Principal, boardId: string) =>
  principal.boards.get(boardId) ?? principal.allBoards;

export function requireBoard(principal: Principal, boardId: string, scope: Scope): void {
  const granted = scopeOn(principal, boardId);
  // Hide the existence of boards the key cannot see.
  if (!granted) throw notFound('Board');
  if (LEVEL[granted] < LEVEL[scope]) throw forbidden(`This action needs the "${scope}" permission`);
}

/** For actions that do not belong to one board, such as creating boards or agents. */
export function requireGlobal(principal: Principal, scope: Scope): void {
  if (!principal.allBoards || LEVEL[principal.allBoards] < LEVEL[scope]) {
    throw forbidden(`This action needs the "${scope}" permission on all boards`);
  }
}
