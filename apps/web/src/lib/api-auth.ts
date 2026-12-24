import { mayDelete, scopesOfRole } from './roles';
import 'server-only';

import { NextResponse } from 'next/server';
import type { MembershipRole, Workspace } from '@clewwiki/db';

import { extractBearerToken } from './agent-token-crypto';
import { lookupAgentToken, touchAgentToken } from './agent-tokens';
import type { AgentTokenRejection } from './agent-tokens';
import { auth } from './auth';
import { recordAudit } from './audit';
import { getAuditSampler } from './audit-sampler';
import { checkFileUploadMutation, checkImageUploadMutation, checkSessionMutation } from './csrf';
import { spaceRightsForUser } from './spaces/visibility';
import { getAgentRateLimitMax, getAgentRateLimitWindowSeconds, getAuthBaseUrl } from './env';
import { TokenBucketRateLimiter } from './rate-limit';
import { hasAllScopes } from './scopes';
import type { AgentScope } from './scopes';
import { chosenOrgFromCookieHeader, getActiveMembership, getWorkspaceById } from './workspace';
import { TWO_STEP_REQUIRED, lacksTwoStep } from './members/two-step-rule';

export interface UserIdentity {
  type: 'user';
  userId: string;
  email: string;
  name: string;
  role: MembershipRole;
  workspaceId: string;
  workspace: Workspace;
  /**
   * The spaces this person can see, or `null` for every space of the workspace
   * — which it is unless a restricted space exists that they are not a member
   * of. The same allowlist a space-limited token carries, so every handler that
   * checks a resource's space against the caller already enforces it.
   */
  spaceIds: string[] | null;
  /** Of those, the ones they may change; see `narrowToWritable`. */
  writableSpaceIds: string[] | null;
  /** The spaces they run without being an administrator of the workspace. */
  managedSpaceIds: string[];
  /** Where they may comment, when `canComment` or their role lets them. */
  commentableSpaceIds: string[] | null;
  canCreateSpaces: boolean;
  canComment: boolean;
  canDelete: boolean;
  /** Set once the identity has been narrowed: everything the caller can see. */
  readableSpaceIds?: string[] | null;
}

export interface AgentIdentity {
  type: 'agent';
  tokenId: string;
  name: string;
  scopes: AgentScope[];
  workspaceId: string;
  workspace: Workspace;
  /**
   * The spaces the token is limited to, or `null` for every space in the
   * workspace. Enforced by the handlers next to the workspace check: a page in
   * a space outside the list answers `404`, exactly like a page in another
   * workspace.
   */
  spaceIds: string[] | null;
  /** Of those, the ones its owner may change; see `narrowToWritable`. */
  writableSpaceIds: string[] | null;
  /** The person the token answers to, or `null` for one from before owners. */
  ownerId: string | null;
  readableSpaceIds?: string[] | null;
}

export type ApiIdentity = UserIdentity | AgentIdentity;

export type AuthResult =
  | {
      ok: true;
      identity: ApiIdentity;
      /**
       * Rate-limit headers for the caller to attach to its response. Present
       * for agent tokens so a well-behaved client can slow down before it is
       * turned away rather than after.
       */
      headers?: Record<string, string>;
    }
  | { ok: false; response: NextResponse };

declare global {
  var __clewwikiAgentRateLimiter: TokenBucketRateLimiter | undefined;
}

function getRateLimiter(): TokenBucketRateLimiter {
  globalThis.__clewwikiAgentRateLimiter ??= new TokenBucketRateLimiter(
    getAgentRateLimitMax(),
    getAgentRateLimitWindowSeconds(),
  );
  return globalThis.__clewwikiAgentRateLimiter;
}

function errorResponse(status: number, code: string, message: string, headers?: HeadersInit) {
  return NextResponse.json({ error: { code, message } }, { status, headers });
}

const UNAUTHORIZED_HEADERS = { 'WWW-Authenticate': 'Bearer realm="clewwiki"' } as const;

/**
 * Resolves the caller of a REST request: either a browser session or an agent
 * bearer token. A request carrying an `Authorization: Bearer` header is only
 * ever evaluated as a token — it never silently falls back to a session cookie,
 * which would let a rejected token borrow the browser's identity.
 */
export interface AuthenticateOptions {
  /**
   * What a cookie-authenticated mutation's body is. Everything is JSON except
   * the image upload, whose body is the image, and the file upload, whose body
   * is the file; each has a check of its own.
   */
  body?: 'json' | 'image' | 'file';
  /**
   * The MCP endpoint counts its requests apart: each tool call is a REST request
   * of its own, and that one is counted too.
   */
  count?: 'rest' | 'mcp';
}

export async function authenticateRequest(
  request: Request,
  options: AuthenticateOptions = {},
): Promise<AuthResult> {
  const bearer = extractBearerToken(request.headers.get('authorization'));
  if (bearer !== null) {
    return authenticateAgent(request, bearer, options.count ?? 'rest');
  }
  return authenticateSession(request, options);
}

async function authenticateSession(request: Request, options: AuthenticateOptions): Promise<AuthResult> {
  // Before the session is even read: a forged cross-site request should learn
  // nothing, not even whether the cookie it borrowed is valid.
  const csrf =
    options.body === 'image'
      ? checkImageUploadMutation(request, getAuthBaseUrl())
      : options.body === 'file'
        ? checkFileUploadMutation(request, getAuthBaseUrl())
        : checkSessionMutation(request, getAuthBaseUrl());
  if (!csrf.ok) {
    return { ok: false, response: errorResponse(403, 'forbidden', csrf.message) };
  }

  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user) {
    return {
      ok: false,
      response: errorResponse(401, 'unauthenticated', 'Authentication required', UNAUTHORIZED_HEADERS),
    };
  }

  const membership = await getActiveMembership(
    session.user.id,
    chosenOrgFromCookieHeader(request.headers.get('cookie')),
  );
  if (!membership) {
    return {
      ok: false,
      response: errorResponse(403, 'no_workspace', 'Account is not a member of any workspace'),
    };
  }

  const workspace = await getWorkspaceById(membership.workspaceId);
  if (!workspace) {
    return {
      ok: false,
      response: errorResponse(403, 'no_workspace', 'Account is not a member of any workspace'),
    };
  }

  if (await lacksTwoStep(workspace, session.user.id)) {
    return {
      ok: false,
      response: errorResponse(403, TWO_STEP_REQUIRED.code, TWO_STEP_REQUIRED.message),
    };
  }

  return {
    ok: true,
    identity: {
      type: 'user',
      userId: session.user.id,
      email: session.user.email,
      name: session.user.name,
      role: membership.role,
      workspaceId: workspace.id,
      workspace,
      canCreateSpaces: membership.canCreateSpaces,
      canComment: membership.canComment,
      canDelete: membership.canDelete,
      ...(await spaceRightsForUser(workspace.id, session.user.id, membership.role)),
    },
  };
}

/**
 * Whoever presents the secret of a token whose owner has left is told so: they
 * hold the token, and "invalid" would send them to check for a typing mistake.
 */
function rejectionMessage(reason: AgentTokenRejection): string {
  if (reason === 'owner_gone') {
    return 'The person this token belongs to is no longer in the organization. An administrator can take the token over.';
  }
  if (reason === 'owner_not_allowed') {
    return 'The person this token belongs to may no longer connect agents. An administrator can allow it again.';
  }
  return 'Invalid or expired token';
}

async function authenticateAgent(request: Request, presented: string, count: 'rest' | 'mcp'): Promise<AuthResult> {
  const route = new URL(request.url).pathname;
  const lookup = await lookupAgentToken(presented);

  if (!lookup.ok) {
    // A token we can identify gets an audit row even though it was rejected:
    // a burst of calls from a revoked token is exactly the signal the log
    // exists for. An unrecognised token has no workspace to attribute.
    // Coalesced to one row per token per window, with the count of the rest:
    // the burst is the signal, and it must not become a write load of its own.
    if (lookup.record) {
      const sample = getAuditSampler().sample(`auth.rejected:${lookup.record.id}`);
      if (sample.write) {
        await recordAudit({
          workspaceId: lookup.record.workspaceId,
          actorType: 'agent',
          actorId: lookup.record.id,
          action: 'auth.rejected',
          target: route,
          metadata: { reason: lookup.reason, method: request.method, suppressed: sample.suppressed },
        });
      }
    }
    return {
      ok: false,
      response: errorResponse(401, 'invalid_token', rejectionMessage(lookup.reason), UNAUTHORIZED_HEADERS),
    };
  }

  // The envelope of a tool call costs half: the call inside it runs out first,
  // and its refusal reaches the agent as an answer of the tool, with a time to wait.
  const decision =
    count === 'mcp'
      ? getRateLimiter().consume(`mcp:${lookup.record.id}`, undefined, 0.5)
      : getRateLimiter().consume(lookup.record.id);
  const rateHeaders: Record<string, string> = {
    'RateLimit-Limit': String(decision.limit),
    'RateLimit-Remaining': String(decision.remaining),
    'RateLimit-Reset': String(decision.resetAfterSeconds),
  };

  if (!decision.allowed) {
    // The limiter protects the handlers; sampling protects the audit table.
    // One row per token per window, carrying how many refusals it stands for.
    const sample = getAuditSampler().sample(`auth.rate_limited:${lookup.record.id}`);
    if (sample.write) {
      await recordAudit({
        workspaceId: lookup.record.workspaceId,
        actorType: 'agent',
        actorId: lookup.record.id,
        action: 'auth.rate_limited',
        target: route,
        metadata: { method: request.method, limit: decision.limit, suppressed: sample.suppressed },
      });
    }
    return {
      ok: false,
      response: errorResponse(429, 'rate_limited', 'Rate limit exceeded', {
        ...rateHeaders,
        'Retry-After': String(decision.resetAfterSeconds),
      }),
    };
  }

  const workspace = await getWorkspaceById(lookup.record.workspaceId);
  if (!workspace) {
    return {
      ok: false,
      response: errorResponse(403, 'no_workspace', 'Token workspace no longer exists'),
    };
  }

  await touchAgentToken(lookup.record.id);
  await recordAudit({
    workspaceId: workspace.id,
    actorType: 'agent',
    actorId: lookup.record.id,
    action: 'api.request',
    target: route,
    metadata: { method: request.method, tokenName: lookup.record.name },
  });

  return {
    ok: true,
    headers: rateHeaders,
    identity: {
      type: 'agent',
      tokenId: lookup.record.id,
      name: lookup.record.name,
      scopes: lookup.scopes,
      workspaceId: workspace.id,
      workspace,
      spaceIds: lookup.spaceIds,
      writableSpaceIds: lookup.writableSpaceIds,
      ownerId: lookup.record.ownerId,
    },
  };
}

/**
 * Scope gate for agent callers. Human sessions are governed by their
 * membership role instead, so they pass through.
 */
export function requireScopes(
  identity: ApiIdentity,
  required: readonly string[],
): NextResponse | null {
  if (identity.type === 'user') {
    // A person's role stands in for a scope list: everything, except for a
    // viewer, who is held to what a read-only token is held to.
    const granted = scopesOfRole(identity.role);
    if (granted === null || hasAllScopes([...granted], required)) {
      if (!required.includes('pages:delete') || mayDelete(identity)) return null;
      return errorResponse(403, 'forbidden', 'Your role in this workspace does not allow deleting');
    }
    return errorResponse(403, 'forbidden', 'Your role in this workspace is read-only');
  }
  if (hasAllScopes(identity.scopes, required)) return null;
  return errorResponse(403, 'insufficient_scope', `Token is missing scope: ${required.join(', ')}`);
}

/**
 * Explicit workspace-scoping gate. Handlers call this with the workspace of the
 * resource they are about to touch. A mismatch answers 404, not 403, so the
 * response does not confirm that the resource exists elsewhere.
 */
export function requireWorkspace(
  identity: ApiIdentity,
  resourceWorkspaceId: string,
): NextResponse | null {
  if (identity.workspaceId === resourceWorkspaceId) return null;
  return errorResponse(404, 'not_found', 'Resource not found');
}

/** True when the caller may reach resources in the space `spaceId`. */
export function canSeeSpace(identity: ApiIdentity, spaceId: string): boolean {
  return identity.spaceIds === null || identity.spaceIds.includes(spaceId);
}

/**
 * Explicit space-scoping gate, the companion of `requireWorkspace`. Handlers
 * call it with the space of the page (or of the page behind a claim or an
 * anchor) they are about to touch. A token limited to other spaces is answered
 * `404`, not `403`, for the same reason: the response must not confirm that the
 * resource exists somewhere the caller cannot see.
 */
export function requireSpace(identity: ApiIdentity, resourceSpaceId: string): NextResponse | null {
  if (canSeeSpace(identity, resourceSpaceId)) return null;
  if (isReadOnlySpace(identity, resourceSpaceId)) return readOnlySpaceResponse();
  return errorResponse(404, 'not_found', 'Resource not found');
}

/**
 * The identity of a caller about to write: it sees only the spaces it may
 * change. Everything a handler looks up is checked against `spaceIds`, so a
 * space the caller only reads falls out of every write the way a hidden one
 * does, and no handler has to ask a second question.
 */
export function narrowToWritable<T extends ApiIdentity>(identity: T): T {
  return { ...identity, spaceIds: identity.writableSpaceIds, readableSpaceIds: identity.spaceIds };
}

/** The same for a caller about to comment, who may be a viewer. An agent comments where it writes. */
export function narrowToCommentable<T extends ApiIdentity>(identity: T): T {
  if (identity.type === 'agent') return narrowToWritable(identity);
  return { ...identity, spaceIds: identity.commentableSpaceIds, readableSpaceIds: identity.spaceIds };
}

/** True when a narrowed caller can read the space and is only refused the write. */
export function isReadOnlySpace(identity: ApiIdentity, spaceId: string): boolean {
  const readable = identity.readableSpaceIds;
  if (readable === undefined || canSeeSpace(identity, spaceId)) return false;
  return readable === null || readable.includes(spaceId);
}

/** They can see the space, so there is nothing to hide: the answer says what is wrong. */
export function readOnlySpaceResponse(): NextResponse {
  return errorResponse(403, 'forbidden', 'This space is read-only for you');
}
