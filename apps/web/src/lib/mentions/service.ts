import 'server-only';

import { and, eq, gt, isNull, or, sql } from 'drizzle-orm';
import { agentTokens, memberships, mentions, spaceMembers, spaces, users } from '@clewwiki/db';

import type { MembershipRole } from '@clewwiki/db';

import { getDatabase } from '../db';
import type { DbExecutor } from '../db';
import { mayConnectAgents, roleInSpace } from '../roles';
import { personHref } from '../people/urls';
import { mentionKey, parseMentions } from './parse';

/**
 * Turning the names in a text into the people and agents they name.
 *
 * Resolved once, when the text is posted, inside the transaction that posts it
 * — a mention is part of the message, and a message that failed to be written
 * addressed nobody. A name matches a member of the workspace by their display
 * name and a live agent token by its name, ignoring case. Two members with the
 * same name are both addressed: the alternative is addressing neither, and a
 * question that reaches one person too many is a smaller failure than one that
 * reaches nobody.
 *
 * A name that matches nobody is not an error. Text is text, `@` appears in it
 * for other reasons, and refusing a comment over it would make the feature
 * something people work around. What resolved comes back to the caller
 * (`mentioned`), so an agent can tell that its `@gateway-team` reached no one.
 */

export type MentionActor = { type: 'user' | 'agent'; id: string };

export interface MentionedActor {
  type: 'user' | 'agent';
  id: string;
  label: string;
  /** When an agent last called the API; null if it never did. Not kept for people. */
  lastSeenAt?: Date | null;
}

/** A token whose owner left or may not connect agents any more reads nothing, so nobody is told to ask it. */
const answers = (token: { binding: string; ownerRole: MembershipRole | null; ownerConnects: boolean | null }): boolean =>
  token.binding !== 'owner' ||
  (token.ownerRole !== null && mayConnectAgents({ role: token.ownerRole, canConnectAgents: token.ownerConnects ?? false }));

const ownerColumns = {
  binding: agentTokens.binding,
  ownerRole: memberships.role,
  ownerConnects: memberships.canConnectAgents,
} as const;
const ownerMembership = and(
  eq(memberships.userId, agentTokens.ownerId),
  eq(memberships.workspaceId, agentTokens.workspaceId),
);

/** Everybody who can be addressed in this workspace: its members and its live tokens. */
export async function listMentionable(
  workspaceId: string,
  executor: DbExecutor = getDatabase(),
  now: Date = new Date(),
): Promise<MentionedActor[]> {
  const [people, agents] = await Promise.all([
    executor
      .select({ id: users.id, label: users.name })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(memberships.workspaceId, workspaceId)),
    executor
      .select({ id: agentTokens.id, label: agentTokens.name, ...ownerColumns })
      .from(agentTokens)
      .leftJoin(memberships, ownerMembership)
      .where(
        and(
          eq(agentTokens.workspaceId, workspaceId),
          isNull(agentTokens.revokedAt),
          or(isNull(agentTokens.expiresAt), gt(agentTokens.expiresAt, now)),
        ),
      ),
  ]);
  return [
    ...people.map((row) => ({ type: 'user' as const, ...row })),
    ...agents.filter(answers).map(({ id, label }) => ({ type: 'agent' as const, id, label })),
  ].sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * Those of them who can open one space. Offering a name whose owner will never
 * be shown the mention would be a promise the inbox does not keep.
 */
export async function listMentionableInSpace(
  workspaceId: string,
  spaceId: string,
  now: Date = new Date(),
): Promise<MentionedActor[]> {
  const db = getDatabase();
  const [space] = await db
    .select({ restricted: spaces.restricted, defaultRole: spaces.defaultRole })
    .from(spaces)
    .where(and(eq(spaces.id, spaceId), eq(spaces.workspaceId, workspaceId)))
    .limit(1);
  if (!space) return [];
  const people = await db
    .select({ id: users.id, label: users.name, role: memberships.role, memberRole: spaceMembers.role })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .leftJoin(spaceMembers, and(eq(spaceMembers.userId, users.id), eq(spaceMembers.spaceId, spaceId)))
    .where(eq(memberships.workspaceId, workspaceId));
  const seeing = people.filter((person) => roleInSpace(person.role, { ...space, memberRole: person.memberRole }) !== null);
  const ids = new Set(seeing.map((person) => person.id));
  const agents = await db
    .select({
      id: agentTokens.id,
      label: agentTokens.name,
      lastSeenAt: agentTokens.lastUsedAt,
      spaceIds: agentTokens.spaceIds,
      ownerId: agentTokens.ownerId,
      ...ownerColumns,
    })
    .from(agentTokens)
    .leftJoin(memberships, ownerMembership)
    .where(
      and(
        eq(agentTokens.workspaceId, workspaceId),
        isNull(agentTokens.revokedAt),
        or(isNull(agentTokens.expiresAt), gt(agentTokens.expiresAt, now)),
      ),
    );
  return [
    ...seeing.map(({ id, label }) => ({ type: 'user' as const, id, label })),
    ...agents
      .filter(
        (token) =>
          answers(token) &&
          (token.spaceIds === null || token.spaceIds.includes(spaceId)) &&
          (token.binding !== 'owner' || (token.ownerId !== null && ids.has(token.ownerId))),
      )
      .map(({ id, label, lastSeenAt }) => ({ type: 'agent' as const, id, label, lastSeenAt })),
  ].sort((a, b) => a.label.localeCompare(b.label));
}

export type MentionSource =
  | { messageId: string }
  | { commentId: string }
  | { reviewId: string }
  /** `before` is the text it replaces: a name that was already there is not news. */
  | { pageId: string; version: number; before: string };

export interface RecordMentionsInput {
  workspaceId: string;
  source: MentionSource;
  /** Whoever wrote the text. Nobody is told that they mentioned themselves. */
  author: MentionActor;
  body: string;
}

/** Stores who `body` addresses, and returns them. Call it inside the transaction that wrote the text. */
export async function recordMentions(executor: DbExecutor, input: RecordMentionsInput): Promise<MentionedActor[]> {
  const { source } = input;
  const wanted = new Set(parseMentions(input.body).map(mentionKey));
  if ('before' in source) for (const name of parseMentions(source.before)) wanted.delete(mentionKey(name));
  if (wanted.size === 0) return [];

  const resolved = (await listMentionable(input.workspaceId, executor)).filter(
    (actor) =>
      wanted.has(mentionKey(actor.label)) && !(actor.type === input.author.type && actor.id === input.author.id),
  );
  if (resolved.length === 0) return [];

  const rows = resolved.map((actor) => ({
    workspaceId: input.workspaceId,
    ...('before' in source ? { pageId: source.pageId, pageVersion: source.version } : source),
    actorType: actor.type,
    actorId: actor.id,
  }));
  if ('before' in source) {
    // Written, taken out and written again is being called twice.
    await executor
      .insert(mentions)
      .values(rows)
      .onConflictDoUpdate({
        target: [mentions.pageId, mentions.actorType, mentions.actorId],
        set: { pageVersion: sql`excluded.page_version`, createdAt: sql`now()` },
      });
  } else {
    await executor.insert(mentions).values(rows).onConflictDoNothing();
  }
  return resolved;
}

/** Finds whom a written name means, for showing it as a link. Null for a name that is nobody's. */
export type MentionLinker = (name: string) => string | null;

export async function mentionLinker(workspaceId: string): Promise<MentionLinker> {
  const hrefs = new Map<string, string>();
  for (const actor of await listMentionable(workspaceId)) {
    const key = mentionKey(actor.label);
    if (!hrefs.has(key)) hrefs.set(key, personHref(actor));
  }
  return (name) => hrefs.get(mentionKey(name)) ?? null;
}
