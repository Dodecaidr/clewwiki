import 'server-only';

import { and, desc, eq, isNull, ne } from 'drizzle-orm';
import { agentTokens, memberships, spaces, users } from '@clewwiki/db';
import type { AgentToken } from '@clewwiki/db';

import {
  classifyTokenLifecycle,
  generateAgentToken,
  parseAgentToken,
  verifyTokenSecret,
} from './agent-token-crypto';
import { getDatabase } from './db';
import { grantableScopes, mayConnectAgents } from './roles';
import { normalizeScopes } from './scopes';
import type { AgentScope } from './scopes';
import { spaceRightsForUser } from './spaces/visibility';
import { getMembership } from './workspace';

export interface IssueAgentTokenInput {
  workspaceId: string;
  name: string;
  scopes: readonly string[];
  /** Days until the token expires. Omit for a non-expiring token. */
  expiresInDays?: number | null;
  /**
   * The spaces the token may reach. `null` or omitted means every space. The
   * caller is responsible for having checked that the ids belong to the
   * workspace; `issueAgentToken` stores what it is given, de-duplicated.
   */
  spaceIds?: readonly string[] | null;
  createdBy: string;
  /**
   * The person the token answers to: it can do what they can and stops when they
   * leave. The issuer, unless said otherwise.
   */
  ownerId?: string;
}

export interface IssuedAgentToken {
  record: AgentToken;
  /** Shown to the operator once and never stored. */
  token: string;
}

export async function issueAgentToken(input: IssueAgentTokenInput): Promise<IssuedAgentToken> {
  const db = getDatabase();
  const generated = generateAgentToken();
  const expiresAt =
    input.expiresInDays && input.expiresInDays > 0
      ? new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000)
      : null;

  const [record] = await db
    .insert(agentTokens)
    .values({
      workspaceId: input.workspaceId,
      name: input.name,
      prefix: generated.prefix,
      tokenHash: generated.tokenHash,
      scopes: normalizeScopes(input.scopes),
      spaceIds: input.spaceIds ? [...new Set(input.spaceIds)] : null,
      expiresAt,
      createdBy: input.createdBy,
      binding: 'owner',
      ownerId: input.ownerId ?? input.createdBy,
    })
    .returning();

  if (!record) {
    throw new Error('Failed to persist agent token');
  }

  return { record, token: generated.token };
}

export type ListedAgentToken = AgentToken & {
  ownerName: string | null;
  /** Why a token that is neither revoked nor expired does not work, if it does not. */
  stoppedBy: 'owner_gone' | 'owner_not_allowed' | null;
};

/** The tokens of a workspace, or only the ones that answer to one person. */
export async function listAgentTokens(
  workspaceId: string,
  options: { ownerId?: string } = {},
): Promise<ListedAgentToken[]> {
  const rows = await getDatabase()
    .select({
      token: agentTokens,
      ownerName: users.name,
      ownerRole: memberships.role,
      ownerConnects: memberships.canConnectAgents,
    })
    .from(agentTokens)
    .leftJoin(users, eq(users.id, agentTokens.ownerId))
    .leftJoin(
      memberships,
      and(eq(memberships.userId, agentTokens.ownerId), eq(memberships.workspaceId, agentTokens.workspaceId)),
    )
    .where(
      and(
        eq(agentTokens.workspaceId, workspaceId),
        options.ownerId === undefined ? undefined : eq(agentTokens.ownerId, options.ownerId),
      ),
    )
    .orderBy(desc(agentTokens.createdAt));
  return rows.map((row) => ({
    ...row.token,
    ownerName: row.ownerName,
    stoppedBy:
      row.token.binding !== 'owner'
        ? null
        : row.ownerRole === null
          ? 'owner_gone'
          : mayConnectAgents({ role: row.ownerRole, canConnectAgents: row.ownerConnects ?? false })
            ? null
            : 'owner_not_allowed',
  }));
}

/**
 * Revokes a token. The workspace id is part of the WHERE clause rather than
 * checked afterwards, so an admin of one workspace cannot revoke another
 * workspace's token even by guessing its id. `ownerId` narrows it the same way
 * for somebody who may only revoke their own.
 */
export async function revokeAgentToken(
  workspaceId: string,
  tokenId: string,
  options: { ownerId?: string } = {},
): Promise<boolean> {
  const db = getDatabase();
  const rows = await db
    .update(agentTokens)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(agentTokens.id, tokenId),
        eq(agentTokens.workspaceId, workspaceId),
        isNull(agentTokens.revokedAt),
        options.ownerId === undefined ? undefined : eq(agentTokens.ownerId, options.ownerId),
      ),
    )
    .returning({ id: agentTokens.id });
  return rows.length > 0;
}

/**
 * Makes an administrator the owner of a token whose own owner has left, or of
 * one from before tokens had owners, so that an agent the team depends on does
 * not have to be set up again.
 *
 * It must not reach further afterwards than it did before. A token with no space
 * list saw what its last owner saw, which nobody can work out once they are
 * gone, so it is limited to the spaces that are open to everybody now. A list is
 * cut down to what its owner could still reach, if they are still here, and so
 * are its scopes. A token that writes keeps only spaces it could write in: under
 * an administrator it would write in all of them.
 */
export async function takeOverAgentToken(
  workspaceId: string,
  tokenId: string,
  adminId: string,
): Promise<{ name: string; previousOwnerId: string | null; limited: boolean } | null> {
  return getDatabase().transaction(async (tx) => {
    const [token] = await tx
      .select()
      .from(agentTokens)
      .where(
        and(eq(agentTokens.id, tokenId), eq(agentTokens.workspaceId, workspaceId), isNull(agentTokens.revokedAt)),
      )
      .limit(1)
      .for('update');
    if (!token || token.ownerId === adminId) return null;

    const writes = normalizeScopes(token.scopes).some((scope) => scope === 'pages:write' || scope === 'pages:delete');
    const limited = token.binding === 'owner' && token.spaceIds === null;
    const open = limited
      ? await tx
          .select({ id: spaces.id })
          .from(spaces)
          .where(
            and(
              eq(spaces.workspaceId, workspaceId),
              eq(spaces.restricted, false),
              writes ? ne(spaces.defaultRole, 'viewer') : undefined,
            ),
          )
      : [];
    const listed = normalizeSpaceIds(token.spaceIds);
    const owner = token.ownerId === null ? null : await getMembership(token.ownerId, workspaceId);
    const rights = token.ownerId !== null && owner ? await spaceRightsForUser(workspaceId, token.ownerId, owner.role) : null;
    const grantable = owner ? grantableScopes(owner) : null;
    const narrowed = {
      ...(listed !== null && rights ? { spaceIds: intersectSpaces(listed, writes ? rights.writableSpaceIds : rights.spaceIds) } : {}),
      ...(grantable ? { scopes: normalizeScopes(token.scopes).filter((scope) => grantable.includes(scope)) } : {}),
    };
    await tx
      .update(agentTokens)
      .set({ binding: 'owner', ownerId: adminId, ...narrowed, ...(limited ? { spaceIds: open.map((space) => space.id) } : {}) })
      .where(eq(agentTokens.id, token.id));
    return { name: token.name, previousOwnerId: token.ownerId, limited };
  });
}

export type AgentTokenRejection =
  | 'malformed'
  | 'unknown'
  | 'invalid'
  | 'revoked'
  | 'expired'
  /** The person it answers to is no longer in the organization. */
  | 'owner_gone'
  /** They are, but may not connect agents any more. */
  | 'owner_not_allowed';

export type AgentTokenLookup =
  | {
      ok: true;
      record: AgentToken;
      /** What the token may do right now, which can be less than what it was issued with. */
      scopes: AgentScope[];
      spaceIds: string[] | null;
      writableSpaceIds: string[] | null;
    }
  | { ok: false; reason: AgentTokenRejection; record?: AgentToken };

/**
 * Resolves a presented bearer token.
 *
 * Lookup happens on the non-secret prefix; the secret itself is only ever
 * compared as a SHA-256 digest, in constant time. Lifecycle (revoked, expired)
 * is decided here, before any handler logic runs, which is what makes
 * revocation and TTL authentication-layer controls rather than write-time ones.
 */
export async function lookupAgentToken(presented: string): Promise<AgentTokenLookup> {
  const parsed = parseAgentToken(presented);
  if (!parsed) {
    return { ok: false, reason: 'malformed' };
  }

  const db = getDatabase();
  const [record] = await db
    .select()
    .from(agentTokens)
    .where(eq(agentTokens.prefix, parsed.prefix))
    .limit(1);

  if (!record) {
    return { ok: false, reason: 'unknown' };
  }

  if (!verifyTokenSecret(parsed.secret, record.tokenHash)) {
    return { ok: false, reason: 'invalid' };
  }

  const lifecycle = classifyTokenLifecycle(record);
  if (lifecycle !== 'active') {
    return { ok: false, reason: lifecycle, record };
  }

  const spaceIds = normalizeSpaceIds(record.spaceIds);
  // A token limited to some spaces cannot add to its own list by making more.
  const scopes = normalizeScopes(record.scopes).filter((scope) => scope !== 'spaces:create' || spaceIds === null);

  if (record.binding === 'standalone') {
    return {
      ok: true,
      record,
      scopes: scopes.filter((scope) => scope !== 'spaces:create'),
      spaceIds,
      writableSpaceIds: spaceIds,
    };
  }

  // Worked out on every request rather than copied into the token: demoting a
  // person, or taking them out of a space, reaches their agents at once.
  const owner = record.ownerId === null ? null : await getMembership(record.ownerId, record.workspaceId);
  if (record.ownerId === null || !owner) return { ok: false, reason: 'owner_gone', record };
  if (!mayConnectAgents(owner)) return { ok: false, reason: 'owner_not_allowed', record };

  const rights = await spaceRightsForUser(record.workspaceId, record.ownerId, owner.role);
  const grantable = grantableScopes(owner);
  return {
    ok: true,
    record,
    scopes: scopes.filter((scope) => grantable.includes(scope)),
    spaceIds: intersectSpaces(spaceIds, rights.spaceIds),
    writableSpaceIds: intersectSpaces(spaceIds, rights.writableSpaceIds),
  };
}

/** What two lists of spaces have in common, where `null` is every space. */
export function intersectSpaces(a: string[] | null, b: string[] | null): string[] | null {
  if (a === null) return b;
  if (b === null) return a;
  return a.filter((id) => b.includes(id));
}

/**
 * Reads the stored space restriction defensively. It is a JSON column, so a
 * row written by hand could hold anything; anything that is not a list of
 * strings is read as the narrowest thing it could mean — no spaces at all —
 * rather than widened to every space.
 */
export function normalizeSpaceIds(value: unknown): string[] | null {
  if (value === null || value === undefined) return null;
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((entry): entry is string => typeof entry === 'string'))];
}

export async function touchAgentToken(tokenId: string): Promise<void> {
  const db = getDatabase();
  await db.update(agentTokens).set({ lastUsedAt: new Date() }).where(eq(agentTokens.id, tokenId));
}
