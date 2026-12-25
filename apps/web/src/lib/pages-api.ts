import 'server-only';

import type { NextResponse } from 'next/server';

import { authenticateRequest, narrowToCommentable, narrowToWritable, requireScopes } from './api-auth';
import type { ApiIdentity, AuthenticateOptions } from './api-auth';
import type { ClaimActor } from './claims/service';
import type { PageActor } from './pages/service';
import { canManageSpace, mayComment } from './roles';

/**
 * The gate every page endpoint passes through: resolve the caller, then check
 * the scope the endpoint needs.
 *
 * Workspace scoping is deliberately *not* done here. It depends on the
 * resource each handler is about to touch, so it stays written out in the
 * handler — in the SQL predicate for a read, and as an explicit comparison for
 * anything read some other way.
 */
export type PagesAuthResult =
  | {
      ok: true;
      identity: ApiIdentity;
      /** Who to record as the author of a write. */
      actor: PageActor;
      workspaceId: string;
      headers: Record<string, string>;
    }
  | { ok: false; response: NextResponse };

export const READ_SCOPES = ['pages:read'] as const;
export const WRITE_SCOPES = ['pages:write'] as const;
/** Deleting a subtree needs its own scope on top of `pages:write`. */
export const DELETE_SCOPES = ['pages:write', 'pages:delete'] as const;

export async function authorizePagesRequest(
  request: Request,
  scopes: readonly string[],
  options: AuthenticateOptions = {},
): Promise<PagesAuthResult> {
  const auth = await authenticateRequest(request, options);
  if (!auth.ok) return { ok: false, response: auth.response };

  const scopeError = requireScopes(auth.identity, scopes);
  if (scopeError) return { ok: false, response: scopeError };

  return {
    ok: true,
    // Any scope but reading means the handler is about to change something.
    identity: scopes.some((scope) => !scope.endsWith(':read')) ? narrowToWritable(auth.identity) : auth.identity,
    actor: actorOf(auth.identity),
    workspaceId: auth.identity.workspaceId,
    headers: auth.headers ?? {},
  };
}

/**
 * The gate of the endpoints that write a comment, a thread or a message. For
 * an agent it is `pages:write`, as everywhere; a person may be a viewer whose
 * role lets them comment, and then sees the spaces they may comment in.
 */
export async function authorizeCommentRequest(request: Request): Promise<PagesAuthResult> {
  const auth = await authenticateRequest(request);
  if (!auth.ok) return { ok: false, response: auth.response };

  if (auth.identity.type === 'agent' || !mayComment(auth.identity)) {
    const scopeError = requireScopes(auth.identity, WRITE_SCOPES);
    if (scopeError) return { ok: false, response: scopeError };
  }
  return {
    ok: true,
    identity: narrowToCommentable(auth.identity),
    actor: actorOf(auth.identity),
    workspaceId: auth.identity.workspaceId,
    headers: auth.headers ?? {},
  };
}

/**
 * The audit and authorship identity of a caller. An agent is recorded as its
 * token, not as the human who issued it: the token is what acted, and it is
 * what gets revoked when the row turns out to be wrong.
 */
export function actorOf(identity: ApiIdentity): PageActor {
  return identity.type === 'user'
    ? { type: 'user', id: identity.userId }
    : { type: 'agent', id: identity.tokenId, ...(identity.ownerId ? { ownerId: identity.ownerId } : {}) };
}

/**
 * The same identity, plus the display name a claim snapshots.
 *
 * Presence has to be able to say "held by Dana" or "held by ci-writer" long
 * after the account is renamed or the token revoked, so the name is copied onto
 * the claim rather than resolved when the board is rendered.
 */
export function claimActorOf(identity: ApiIdentity): ClaimActor {
  return { ...actorOf(identity), label: identity.name };
}

/**
 * True only for a human administrator of the workspace.
 *
 * Force-releasing someone else's claim is an administrative act; an agent token
 * carries scopes but no role, so it can never take a claim away from a holder
 * no matter how broad its scopes are.
 */
export function isWorkspaceAdmin(identity: ApiIdentity): boolean {
  return identity.type === 'user' && identity.role === 'admin';
}

/**
 * True for a person who runs this space: an administrator of the workspace or of
 * the space. Never for a token, for the reason above.
 */
export function isSpaceManager(identity: ApiIdentity, spaceId: string): boolean {
  return identity.type === 'user' && canManageSpace(identity, spaceId);
}

/** Whether the caller could write in this space: what `can_write` tells an agent up front. */
export function mayWriteSpace(identity: ApiIdentity, spaceId: string): boolean {
  if (requireScopes(identity, WRITE_SCOPES) !== null) return false;
  return identity.writableSpaceIds === null || identity.writableSpaceIds.includes(spaceId);
}
