import 'server-only';

import { and, asc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { agentTokens, claims, customRoles, devStreams, formerMembers, memberships, pages, presenceHeartbeats, spaces, users } from '@clewwiki/db';
import type { MembershipRole, Workspace } from '@clewwiki/db';

import { getDatabase } from '../db';
import { streamIssueKeys } from '../development/service';
import { PERSON_WINDOW_MS } from '../presence/live';
import { findIssueKeys, readTrackers } from '../trackers/settings';

/**
 * What one person, or one agent, has been doing in the wiki.
 *
 * Nothing is recorded for this: like the inbox, it is read from the tables the
 * work itself lives in — versions, comments, messages, reviews, files — under
 * the visibility of whoever is looking. Two people can therefore see different
 * histories of a third, and a discussion that was cleaned up is not in either.
 */

export type ActorType = 'user' | 'agent';
export interface ActorKey {
  type: ActorType;
  id: string;
}

export interface Person extends ActorKey {
  name: string;
  /** Their role, for a member. Null for an agent and for somebody who has left. */
  role: MembershipRole | null;
  /** The role the organization named, when they hold one. */
  roleName: string | null;
  /** An agent whose token was revoked or expired, a person who is no longer a member. */
  gone: boolean;
  since: Date | null;
  /** The agents that answer to this person, or the person this agent answers to. */
  agents: Array<{ id: string; name: string; gone: boolean }>;
  owner: { id: string; name: string } | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Somebody of this workspace, or null: an id of another organization answers the same as a made-up one. */
export async function getPerson(workspaceId: string, key: ActorKey, now: Date = new Date()): Promise<Person | null> {
  const db = getDatabase();
  const over = (token: { revokedAt: Date | null; expiresAt: Date | null }): boolean =>
    token.revokedAt !== null || (token.expiresAt !== null && token.expiresAt <= now);

  if (key.type === 'agent') {
    if (!UUID.test(key.id)) return null;
    const [token] = await db
      .select({
        name: agentTokens.name,
        revokedAt: agentTokens.revokedAt,
        expiresAt: agentTokens.expiresAt,
        createdAt: agentTokens.createdAt,
        ownerId: users.id,
        ownerName: users.name,
      })
      .from(agentTokens)
      .leftJoin(users, eq(users.id, agentTokens.ownerId))
      .where(and(eq(agentTokens.workspaceId, workspaceId), eq(agentTokens.id, key.id)))
      .limit(1);
    if (!token) return null;
    return {
      ...key,
      name: token.name,
      role: null,
      roleName: null,
      gone: over(token),
      since: token.createdAt,
      agents: [],
      owner: token.ownerId !== null && token.ownerName !== null ? { id: token.ownerId, name: token.ownerName } : null,
    };
  }

  const [member] = await db
    .select({ name: users.name, role: memberships.role, roleName: customRoles.name, since: memberships.createdAt })
    .from(memberships)
    .leftJoin(customRoles, eq(customRoles.id, memberships.customRoleId))
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, key.id)))
    .limit(1);
  if (!member) return getFormerMember(workspaceId, key);
  const tokens = await db
    .select({
      id: agentTokens.id,
      name: agentTokens.name,
      revokedAt: agentTokens.revokedAt,
      expiresAt: agentTokens.expiresAt,
    })
    .from(agentTokens)
    .where(and(eq(agentTokens.workspaceId, workspaceId), eq(agentTokens.ownerId, key.id)))
    .orderBy(asc(agentTokens.name));
  return {
    ...key,
    name: member.name,
    role: member.role,
    roleName: member.roleName,
    gone: false,
    since: member.since,
    agents: tokens.map((token) => ({ id: token.id, name: token.name, gone: over(token) })),
    owner: null,
  };
}

/**
 * Somebody who left, whose name still stands on what they wrote. Known here only
 * if there is such work: an account of another organization is nobody.
 */
async function getFormerMember(workspaceId: string, key: ActorKey): Promise<Person | null> {
  const [former] = await getDatabase()
    .select({ name: formerMembers.name })
    .from(formerMembers)
    .where(and(eq(formerMembers.workspaceId, workspaceId), eq(formerMembers.userId, key.id)))
    .limit(1);
  // The name they have now, when the account is still somebody's.
  const [left] = await getDatabase()
    .select({ name: users.name })
    .from(users)
    .where(
      and(
        eq(users.id, key.id),
        sql`(
          exists (select 1 from page_revisions r join pages p on p.id = r.page_id
            where p.workspace_id = ${workspaceId} and r.author_type = 'user' and r.author_id = ${key.id})
          or exists (select 1 from page_comments c
            where c.workspace_id = ${workspaceId} and c.author_type = 'user' and c.author_id = ${key.id})
          or exists (select 1 from discussion_messages m
            where m.workspace_id = ${workspaceId} and m.author_type = 'user' and m.author_id = ${key.id})
        )`,
      ),
    )
    .limit(1);
  const name = left?.name ?? former?.name;
  return name ? { ...key, name, role: null, roleName: null, gone: true, since: null, agents: [], owner: null } : null;
}

export type ActivityKind = 'version' | 'comment' | 'message' | 'review' | 'file';

export interface Activity {
  kind: ActivityKind;
  id: string;
  at: Date;
  by: ActorKey;
  space: { id: string; key: string };
  /** The page it was on. Null for a discussion and for a file of the space. */
  pageId: string | null;
  discussionId: string | null;
  fileId: string | null;
  /** The page's, the discussion's or the file's name. */
  title: string;
  /** What was said: a comment, a message, a note. */
  text: string | null;
  version: number | null;
  added: number | null;
  removed: number | null;
  /** For a review: `accepted` or `reverted`. */
  decision: string | null;
  /** The issues it belongs to, as far as the wiki can tell. */
  issues: string[];
}

export interface ActivityQuery {
  workspace: Pick<Workspace, 'id' | 'settings'>;
  /** Whose work: one person, one agent, or a person together with their agents. */
  actors: readonly ActorKey[];
  /** The spaces the reader can see; null for all of them. */
  spaceIds: readonly string[] | null;
  before?: Date;
  since?: Date;
  limit: number;
}

/** A page that names more issues than this is an overview, not the work on any one of them. */
const MAX_ISSUES_OF_A_PAGE = 3;

export async function listActivity(query: ActivityQuery): Promise<Activity[]> {
  const { workspace, actors, spaceIds } = query;
  if (actors.length === 0 || spaceIds?.length === 0) return [];

  const idsOf = (type: ActorType): string[] => actors.filter((actor) => actor.type === type).map((actor) => actor.id);
  const list = (ids: readonly string[]): SQL => sql.join(ids.map((id) => sql`${id}`), sql`, `);
  const byOneOf = (type: SQL, id: SQL): SQL => {
    const parts = (['user', 'agent'] as const)
      .filter((kind) => idsOf(kind).length > 0)
      .map((kind) => sql`(${type} = ${kind} and ${id} in (${list(idsOf(kind))}))`);
    return sql`(${sql.join(parts, sql` or `)})`;
  };
  const inWindow = (at: SQL): SQL => sql`${
    query.before ? sql`${at} < ${query.before.toISOString()}::timestamptz` : sql`true`
  } and ${query.since ? sql`${at} >= ${query.since.toISOString()}::timestamptz` : sql`true`}`;
  const visible = (space: SQL): SQL => (spaceIds === null ? sql`true` : sql`${space}::text in (${list(spaceIds)})`);
  // Typed in somebody else's live session: theirs too, though another person saved it.
  const people = idsOf('user');
  const contributed =
    people.length === 0
      ? sql`false`
      : sql`exists (select 1 from jsonb_array_elements_text(coalesce(r.contributors, '[]'::jsonb)) c where c in (${list(people)}))`;

  const rows = await getDatabase().execute<{
    kind: ActivityKind;
    id: string;
    at: Date | string;
    by_type: ActorType;
    by_id: string;
    space_id: string;
    space_key: string;
    page_id: string | null;
    discussion_id: string | null;
    file_id: string | null;
    title: string;
    text: string | null;
    version: number | null;
    added: number | null;
    removed: number | null;
    decision: string | null;
    stream_id: string | null;
  }>(sql`
    select a.*, s.key as space_key from (
      (select 'version' as kind, r.id, r.created_at as at, r.author_type as by_type, r.author_id as by_id,
        p.space_id, p.id as page_id, null::uuid as discussion_id, null::uuid as file_id, p.title, r.note as text,
        r.version, r.lines_added as added, r.lines_removed as removed, null::text as decision, null::uuid as stream_id
      from page_revisions r join pages p on p.id = r.page_id
      where p.workspace_id = ${workspace.id} and p.deleted_at is null
        and (${byOneOf(sql`r.author_type`, sql`r.author_id`)} or ${contributed})
        and ${inWindow(sql`r.created_at`)} and ${visible(sql`p.space_id`)}
      order by r.created_at desc limit ${query.limit})
      union all
      (select 'comment', c.id, c.created_at, c.author_type, c.author_id,
        p.space_id, p.id, null, null, p.title, c.body, null, null, null, null, null
      from page_comments c join pages p on p.id = c.page_id
      where c.workspace_id = ${workspace.id} and p.deleted_at is null
        and ${byOneOf(sql`c.author_type`, sql`c.author_id`)}
        and ${inWindow(sql`c.created_at`)} and ${visible(sql`p.space_id`)}
      order by c.created_at desc limit ${query.limit})
      union all
      (select 'message', m.id, m.created_at, m.author_type, m.author_id,
        d.space_id, null, d.id, null, d.title, m.body, null, null, null, null, d.stream_id
      from discussion_messages m join discussions d on d.id = m.discussion_id
      where m.workspace_id = ${workspace.id} and d.expires_at > now()
        and ${byOneOf(sql`m.author_type`, sql`m.author_id`)}
        and ${inWindow(sql`m.created_at`)} and ${visible(sql`d.space_id`)}
      order by m.created_at desc limit ${query.limit})
      union all
      (select 'review', v.id, v.created_at, 'user'::actor_type, v.reviewer_id,
        p.space_id, p.id, null, null, p.title, v.note, v.to_version, null, null, v.decision::text, null
      from page_reviews v join pages p on p.id = v.page_id
      where v.workspace_id = ${workspace.id} and p.deleted_at is null
        and ${byOneOf(sql`'user'`, sql`v.reviewer_id`)}
        and ${inWindow(sql`v.created_at`)} and ${visible(sql`p.space_id`)}
      order by v.created_at desc limit ${query.limit})
      union all
      (select 'file', fv.id, fv.created_at, fv.created_by_type, fv.created_by_id,
        coalesce(p.space_id, f.space_id), p.id, null, f.id, f.name, fv.note, fv.version, null, null, null, null
      from page_file_versions fv join page_files f on f.id = fv.file_id left join pages p on p.id = f.page_id
      where fv.workspace_id = ${workspace.id} and f.deleted_at is null and p.deleted_at is null
        and ${byOneOf(sql`fv.created_by_type`, sql`fv.created_by_id`)}
        and ${inWindow(sql`fv.created_at`)} and ${visible(sql`coalesce(p.space_id, f.space_id)`)}
      order by fv.created_at desc limit ${query.limit})
    ) a join spaces s on s.id = a.space_id
    order by a.at desc, a.id
    limit ${query.limit}
  `);

  const found = [...rows];
  const issues = await issuesOf(
    workspace,
    found.map((row) => ({ pageId: row.page_id, streamId: row.stream_id })),
  );
  const trackers = readTrackers(workspace);
  return found.map((row) => ({
    kind: row.kind,
    id: row.id,
    at: row.at instanceof Date ? row.at : new Date(row.at),
    by: { type: row.by_type, id: row.by_id },
    space: { id: row.space_id, key: row.space_key },
    pageId: row.page_id,
    discussionId: row.discussion_id,
    fileId: row.file_id,
    title: row.title,
    text: row.text,
    version: row.version,
    added: row.added,
    removed: row.removed,
    decision: row.decision,
    issues: [
      ...new Set([
        ...findIssueKeys(`${row.title}\n${row.text ?? ''}`, trackers),
        ...(row.page_id === null ? [] : (issues.pages.get(row.page_id) ?? [])),
        ...(row.stream_id === null ? [] : (issues.streams.get(row.stream_id) ?? [])),
      ]),
    ],
  }));
}

/**
 * The issues pages and lines of work belong to. A page belongs to those of the
 * stream it documents, and to those it names itself when they are few.
 */
async function issuesOf(
  workspace: Pick<Workspace, 'id' | 'settings'>,
  sources: ReadonlyArray<{ pageId: string | null; streamId: string | null }>,
): Promise<{ pages: Map<string, string[]>; streams: Map<string, string[]> }> {
  const pageIds = [...new Set(sources.flatMap((source) => source.pageId ?? []))];
  const db = getDatabase();
  const trackers = readTrackers(workspace);
  const result = { pages: new Map<string, string[]>(), streams: new Map<string, string[]>() };
  if (trackers.length === 0) return result;

  const [texts, streams] = await Promise.all([
    pageIds.length === 0
      ? []
      : db
          .select({ id: pages.id, summary: pages.summary, body: pages.body })
          .from(pages)
          .where(and(eq(pages.workspaceId, workspace.id), inArray(pages.id, pageIds))),
    db.select().from(devStreams).where(eq(devStreams.workspaceId, workspace.id)),
  ]);
  for (const text of texts) {
    const named = findIssueKeys(`${text.summary ?? ''}\n${text.body}`, trackers);
    result.pages.set(text.id, named.length <= MAX_ISSUES_OF_A_PAGE ? named : []);
  }
  for (const stream of streams) {
    const keys = streamIssueKeys(stream, workspace);
    result.streams.set(stream.id, keys);
    if (stream.docsPageId !== null) {
      result.pages.set(stream.docsPageId, [...(result.pages.get(stream.docsPageId) ?? []), ...keys]);
    }
  }
  return result;
}

export interface TaskSummary {
  issue: string;
  /** How many of each kind of thing they did for it. */
  counts: Partial<Record<ActivityKind, number>>;
  added: number;
  removed: number;
  last: Date;
}

/** The same work, issue by issue, the latest first. */
export function summariseTasks(activity: readonly Activity[]): TaskSummary[] {
  const tasks = new Map<string, TaskSummary>();
  for (const item of activity) {
    for (const issue of item.issues) {
      const task = tasks.get(issue) ?? { issue, counts: {}, added: 0, removed: 0, last: item.at };
      task.counts[item.kind] = (task.counts[item.kind] ?? 0) + 1;
      task.added += item.added ?? 0;
      task.removed += item.removed ?? 0;
      if (item.at > task.last) task.last = item.at;
      tasks.set(issue, task);
    }
  }
  return [...tasks.values()].sort((a, b) => b.last.getTime() - a.last.getTime());
}

export interface ActivityLine extends Activity {
  /** How many versions in a row this line stands for. */
  count: number;
}

/** Saves of one page one after another are one line: a morning of autosaves is one piece of work. */
export function foldActivity(activity: readonly Activity[], dayOf: (at: Date) => string): ActivityLine[] {
  const lines: ActivityLine[] = [];
  for (const item of activity) {
    const above = lines.at(-1);
    if (
      above &&
      item.kind === 'version' &&
      above.kind === 'version' &&
      item.pageId === above.pageId &&
      item.by.id === above.by.id &&
      item.text === null &&
      dayOf(item.at) === dayOf(above.at)
    ) {
      above.count += 1;
      above.added = (above.added ?? 0) + (item.added ?? 0);
      above.removed = (above.removed ?? 0) + (item.removed ?? 0);
      continue;
    }
    lines.push({ ...item, count: 1 });
  }
  return lines;
}

export interface CurrentWork {
  pageId: string;
  title: string;
  spaceKey: string;
  by: ActorKey;
}

/**
 * What they are editing at this moment, in spaces the reader can see: pages
 * they hold a claim on, and pages they have open in the editor. The second is
 * needed because a shared session holds one claim for everybody typing in it.
 */
export async function listCurrentWork(
  workspaceId: string,
  actors: readonly ActorKey[],
  spaceIds: readonly string[] | null,
  now: Date = new Date(),
): Promise<CurrentWork[]> {
  if (actors.length === 0 || spaceIds?.length === 0) return [];
  const db = getDatabase();
  const page = { pageId: pages.id, title: pages.title, spaceKey: spaces.key };
  const readable = and(
    isNull(pages.deletedAt),
    spaceIds === null ? undefined : inArray(pages.spaceId, [...spaceIds]),
  );
  const people = actors.filter((actor) => actor.type === 'user').map((actor) => actor.id);
  const [held, open] = await Promise.all([
    db
      .select({ ...page, type: claims.holderType, id: claims.holderId })
      .from(claims)
      .innerJoin(pages, eq(pages.id, claims.pageId))
      .innerJoin(spaces, eq(spaces.id, pages.spaceId))
      .where(
        and(
          eq(claims.workspaceId, workspaceId),
          inArray(claims.holderId, actors.map((actor) => actor.id)),
          isNull(claims.releasedAt),
          gt(claims.expiresAt, now),
          readable,
        ),
      ),
    people.length === 0
      ? []
      : db
          .select({ ...page, type: sql<ActorType>`'user'`, id: presenceHeartbeats.userId })
          .from(presenceHeartbeats)
          .innerJoin(pages, eq(pages.id, presenceHeartbeats.pageId))
          .innerJoin(spaces, eq(spaces.id, pages.spaceId))
          .where(
            and(
              eq(presenceHeartbeats.workspaceId, workspaceId),
              inArray(presenceHeartbeats.userId, people),
              eq(presenceHeartbeats.mode, 'editing'),
              gt(presenceHeartbeats.seenAt, new Date(now.getTime() - PERSON_WINDOW_MS)),
              readable,
            ),
          ),
  ]);
  const work = new Map<string, CurrentWork>();
  for (const { type, id, ...row } of [...held, ...open]) {
    if (!actors.some((actor) => actor.type === type && actor.id === id)) continue;
    work.set(`${row.pageId}:${type}:${id}`, { ...row, by: { type, id } });
  }
  return [...work.values()].sort((a, b) => a.title.localeCompare(b.title));
}
