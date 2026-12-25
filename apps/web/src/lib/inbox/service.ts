import 'server-only';

import { and, desc, eq, gt, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  discussionMessages,
  discussions,
  inboxMarks,
  mentions,
  pageComments,
  pageFiles,
  pageFileVersions,
  pageReviews,
  pageRevisions,
  pages,
  spaces,
  agentTokens,
  users,
} from '@clewwiki/db';

import { getDatabase } from '../db';
import { isDeclined } from '../reviews/decisions';
import { fileSpace } from '../files/service';
import { mentionKey, splitMentions } from '../mentions/parse';

/**
 * The inbox: what happened, since you last looked, to things you had a hand in.
 *
 * It answers one question for a person and for an agent alike — *did anybody
 * answer me?* — and it answers it by reading, not by having been told. Nothing
 * is written when a message is posted or a page is reviewed; the inbox is a
 * query over the tables those things already live in:
 *
 * - a message, a comment, a page or a review note that addresses you by name (`@[Name]`);
 * - a message in a discussion you opened or spoke in;
 * - a discussion you took part in being resolved;
 * - a reply in a comment thread you started or replied in;
 * - a comment on a page as you left it — on the version you wrote;
 * - a review, accepting or reverting, of changes that include yours;
 * - a new version of a file on a page, or in a space, you watch;
 * - changes to a page you watch, one item per page however many there were.
 *
 * Always by somebody else: nobody is notified of their own words.
 *
 * Being a query is what keeps it honest. A discussion that expired is not in
 * the inbox, because it is not in the database. A space you can no longer see
 * contributes nothing, because `spaceIds` — the same allowlist every other read
 * is held to — is applied when the inbox is read, not when the event happened.
 * A page that was deleted takes its comments and reviews out with it.
 *
 * A mention is the one item that is stored rather than derived, because who a
 * name meant can only be decided when it is written. It is still held to the
 * same rules: the row dies with the message or comment it was written in, and
 * the reader's visibility is applied here, when it is read.
 *
 * The other thing stored is how far each actor has read (`inbox_marks`): a single
 * timestamp, because "mark everything up to here as read" is the operation both
 * a person clicking a button and an agent finishing a turn actually perform.
 */

export type InboxActor = { type: 'user' | 'agent'; id: string };

export const INBOX_KINDS = [
  'mention',
  'discussion.message',
  'discussion.resolved',
  'comment.reply',
  'comment.new',
  'review.decided',
  'file.version',
  'page.updated',
] as const;
export type InboxKind = (typeof INBOX_KINDS)[number];

export interface InboxItem {
  kind: InboxKind;
  /** The row this item is about: a message, a discussion, a comment or a review. */
  id: string;
  at: Date;
  unread: boolean;
  space: { id: string; key: string };
  /** Who did it. Null when the system closed a discussion for inactivity. */
  by: { type: 'user' | 'agent'; label: string } | null;
  /** The discussion's title or the page's. */
  title: string;
  /** The opening of what was said, when something was. */
  excerpt: string | null;
  discussionId: string | null;
  pageId: string | null;
  /** For a comment: the thread it belongs to. */
  threadId: string | null;
  /** For a review: what was decided. */
  decision: string | null;
  /** For a file version: which file, under which name, and which version. */
  file: { id: string; name: string; version: number } | null;
  /** For changes to a watched page: how many versions there were in the window, and the latest. */
  changes: { count: number; version: number } | null;
}

/** Nothing older than this is listed. */
export const INBOX_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
/** An actor who has never read their inbox is not told about anything older than this. */
export const INBOX_FIRST_READ_MS = 14 * 24 * 60 * 60 * 1000;
export const INBOX_MAX_LIMIT = 100;
const EXCERPT_LENGTH = 240;

export interface InboxQuery {
  workspaceId: string;
  actor: InboxActor;
  /** The spaces the caller can see; null for all of them. */
  spaceIds: readonly string[] | null;
  limit?: number;
  unreadOnly?: boolean;
  /** Only what somebody said to the reader, without the changes to what they watch. */
  personal?: boolean;
  now?: Date;
}

export interface Inbox {
  items: InboxItem[];
  /** Unread among the items returned — capped by `limit`, like the list. */
  unread: number;
  /** Everything after this is unread. */
  seenAt: Date;
}

export async function getSeenAt(workspaceId: string, actor: InboxActor, now: Date = new Date()): Promise<Date> {
  const [mark] = await getDatabase()
    .select({ seenAt: inboxMarks.seenAt })
    .from(inboxMarks)
    .where(
      and(
        eq(inboxMarks.workspaceId, workspaceId),
        eq(inboxMarks.actorType, actor.type),
        eq(inboxMarks.actorId, actor.id),
      ),
    )
    .limit(1);
  return mark?.seenAt ?? new Date(now.getTime() - INBOX_FIRST_READ_MS);
}

/**
 * Moves the mark forward to `upTo` — never back, and never past now, so that
 * something which arrives while the caller is reading stays unread.
 */
export async function markInboxRead(
  workspaceId: string,
  actor: InboxActor,
  upTo: Date = new Date(),
  now: Date = new Date(),
): Promise<Date> {
  const seenAt = upTo.getTime() > now.getTime() ? now : upTo;
  const [row] = await getDatabase()
    .insert(inboxMarks)
    .values({ workspaceId, actorType: actor.type, actorId: actor.id, seenAt })
    .onConflictDoUpdate({
      target: [inboxMarks.workspaceId, inboxMarks.actorType, inboxMarks.actorId],
      set: { seenAt: sql`greatest(${inboxMarks.seenAt}, excluded.seen_at)` },
    })
    .returning({ seenAt: inboxMarks.seenAt });
  return row?.seenAt ?? seenAt;
}

export async function getInbox(query: InboxQuery): Promise<Inbox> {
  const now = query.now ?? new Date();
  const limit = Math.min(Math.max(query.limit ?? 30, 1), INBOX_MAX_LIMIT);
  const seenAt = await getSeenAt(query.workspaceId, query.actor, now);
  if (query.spaceIds !== null && query.spaceIds.length === 0) return { items: [], unread: 0, seenAt };

  const windowStart = new Date(now.getTime() - INBOX_WINDOW_MS);
  const since = query.unreadOnly === true && seenAt > windowStart ? seenAt : windowStart;
  const scope: Scope = { ...query, since, limit, now };

  const found = await Promise.all([
    messageMentionItems(scope),
    commentMentionItems(scope),
    pageMentionItems(scope),
    reviewMentionItems(scope),
    discussionMessageItems(scope),
    discussionResolvedItems(scope),
    commentItems(scope),
    reviewItems(scope),
    ...(query.personal ? [] : [fileVersionItems(scope), pageChangeItems(scope)]),
  ]);

  // Being addressed in a thread you are already in is one event, not two, and
  // "you were mentioned" is the more useful way to say it.
  const mentioned = new Set(found.flat().filter((item) => item.kind === 'mention').map((item) => item.id));
  const items = found
    .flat()
    .filter((item) => item.kind === 'mention' || !mentioned.has(item.id))
    .sort((a, b) => b.at.getTime() - a.at.getTime() || a.id.localeCompare(b.id))
    .slice(0, limit)
    .map((item) => ({ ...item, unread: item.at.getTime() > seenAt.getTime() }));

  return { items, unread: items.filter((item) => item.unread).length, seenAt };
}

/** How many unread items there are, up to `cap` — what a badge needs and no more. */
export async function countUnread(query: Omit<InboxQuery, 'limit' | 'unreadOnly'>, cap = 99): Promise<number> {
  const inbox = await getInbox({ ...query, unreadOnly: true, limit: Math.min(cap + 1, INBOX_MAX_LIMIT) });
  return inbox.unread;
}

/* ------------------------------------------------------------------ */
/* The readings                                                        */
/* ------------------------------------------------------------------ */

interface Scope extends InboxQuery {
  since: Date;
  limit: number;
  now: Date;
}

type Draft = Omit<InboxItem, 'unread'>;

function inSpaces(column: typeof spaces.id | typeof discussions.spaceId, scope: Scope): SQL | undefined {
  return scope.spaceIds === null ? undefined : inArray(column, [...scope.spaceIds]);
}

function excerptOf(text: string | null): string | null {
  if (text === null) return null;
  // The editor writes a space at the end of a line as an entity.
  const flat = text.replace(/&#x20;|\s+/g, ' ').replace(/ {2,}/g, ' ').trim();
  if (flat === '') return null;
  return flat.length <= EXCERPT_LENGTH ? flat : `${flat.slice(0, EXCERPT_LENGTH - 1).trimEnd()}…`;
}

/** True for a discussion the actor opened or spoke in before `before`. */
function tookPartInDiscussion(scope: Scope, before: SQL): SQL {
  const { actor } = scope;
  return sql`(
    (${discussions.openedByType} = ${actor.type} and ${discussions.openedById} = ${actor.id})
    or exists (
      select 1 from discussion_messages mine
      where mine.discussion_id = ${discussions.id}
        and mine.author_type = ${actor.type}
        and mine.author_id = ${actor.id}
        and mine.created_at < ${before}
    )
  )`;
}

async function messageMentionItems(scope: Scope): Promise<Draft[]> {
  const { actor } = scope;
  const rows = await getDatabase()
    .select({
      id: discussionMessages.id,
      at: discussionMessages.createdAt,
      authorType: discussionMessages.authorType,
      authorLabel: discussionMessages.authorLabel,
      body: discussionMessages.body,
      discussionId: discussions.id,
      title: discussions.title,
      spaceId: spaces.id,
      spaceKey: spaces.key,
    })
    .from(mentions)
    .innerJoin(discussionMessages, eq(discussionMessages.id, mentions.messageId))
    .innerJoin(discussions, eq(discussions.id, discussionMessages.discussionId))
    .innerJoin(spaces, eq(spaces.id, discussions.spaceId))
    .where(
      and(
        eq(mentions.workspaceId, scope.workspaceId),
        eq(mentions.actorType, actor.type),
        eq(mentions.actorId, actor.id),
        gt(mentions.createdAt, scope.since),
        gt(discussions.expiresAt, scope.now),
        inSpaces(discussions.spaceId, scope),
      ),
    )
    .orderBy(desc(mentions.createdAt))
    .limit(scope.limit);

  return rows.map((row) => ({
    kind: 'mention',
    id: row.id,
    at: row.at,
    space: { id: row.spaceId, key: row.spaceKey },
    by: { type: row.authorType, label: row.authorLabel },
    title: row.title,
    excerpt: excerptOf(row.body),
    discussionId: row.discussionId,
    pageId: null,
    threadId: null,
    decision: null,
    file: null,
    changes: null,
  }));
}

async function commentMentionItems(scope: Scope): Promise<Draft[]> {
  const { actor } = scope;
  const rows = await getDatabase()
    .select({
      id: pageComments.id,
      at: pageComments.createdAt,
      parentId: pageComments.parentId,
      authorType: pageComments.authorType,
      authorLabel: pageComments.authorLabel,
      body: pageComments.body,
      pageId: pages.id,
      title: pages.title,
      spaceId: spaces.id,
      spaceKey: spaces.key,
    })
    .from(mentions)
    .innerJoin(pageComments, eq(pageComments.id, mentions.commentId))
    .innerJoin(pages, eq(pages.id, pageComments.pageId))
    .innerJoin(spaces, eq(spaces.id, pages.spaceId))
    .where(
      and(
        eq(mentions.workspaceId, scope.workspaceId),
        eq(mentions.actorType, actor.type),
        eq(mentions.actorId, actor.id),
        gt(mentions.createdAt, scope.since),
        isNull(pages.deletedAt),
        inSpaces(spaces.id, scope),
      ),
    )
    .orderBy(desc(mentions.createdAt))
    .limit(scope.limit);

  return rows.map((row) => ({
    kind: 'mention',
    id: row.id,
    at: row.at,
    space: { id: row.spaceId, key: row.spaceKey },
    by: { type: row.authorType, label: row.authorLabel },
    title: row.title,
    excerpt: excerptOf(row.body),
    discussionId: null,
    pageId: row.pageId,
    threadId: row.parentId ?? row.id,
    decision: null,
    file: null,
    changes: null,
  }));
}

/** The line of a page that names one of `labels`: what they were called for. */
function lineNaming(body: string, label: string | null): string | null {
  if (label === null) return null;
  const wanted = mentionKey(label);
  return (
    body
      .split('\n')
      .map((line) => line.replace(/\\([[\]_.*~-])/g, '$1'))
      .find((line) => splitMentions(line).some((part) => part.name !== null && mentionKey(part.name) === wanted)) ?? null
  );
}

async function pageMentionItems(scope: Scope): Promise<Draft[]> {
  const { actor } = scope;
  const db = getDatabase();
  const author = alias(users, 'author');
  const authorToken = alias(agentTokens, 'author_token');
  const [rows, [self]] = await Promise.all([
    db
      .select({
        id: mentions.id,
        at: mentions.createdAt,
        body: pageRevisions.body,
        authorType: pageRevisions.authorType,
        authorName: author.name,
        tokenName: authorToken.name,
        pageId: pages.id,
        title: pages.title,
        spaceId: spaces.id,
        spaceKey: spaces.key,
      })
      .from(mentions)
      .innerJoin(pages, eq(pages.id, mentions.pageId))
      .innerJoin(pageRevisions, and(eq(pageRevisions.pageId, pages.id), eq(pageRevisions.version, mentions.pageVersion)))
      .innerJoin(spaces, eq(spaces.id, pages.spaceId))
      .leftJoin(author, and(eq(pageRevisions.authorType, 'user'), eq(author.id, pageRevisions.authorId)))
      .leftJoin(
        authorToken,
        and(eq(pageRevisions.authorType, 'agent'), sql`${authorToken.id}::text = ${pageRevisions.authorId}`),
      )
      .where(
        and(
          eq(mentions.workspaceId, scope.workspaceId),
          eq(mentions.actorType, actor.type),
          eq(mentions.actorId, actor.id),
          gt(mentions.createdAt, scope.since),
          isNull(pages.deletedAt),
          inSpaces(spaces.id, scope),
        ),
      )
      .orderBy(desc(mentions.createdAt))
      .limit(scope.limit),
    actor.type === 'user'
      ? db.select({ name: users.name }).from(users).where(eq(users.id, actor.id)).limit(1)
      : db.select({ name: agentTokens.name }).from(agentTokens).where(eq(agentTokens.id, actor.id)).limit(1),
  ]);

  return rows.map((row) => ({
    kind: 'mention',
    id: row.id,
    at: row.at,
    space: { id: row.spaceId, key: row.spaceKey },
    by: {
      type: row.authorType,
      label: row.authorName ?? row.tokenName ?? (row.authorType === 'agent' ? 'an agent' : 'someone'),
    },
    title: row.title,
    excerpt: excerptOf(lineNaming(row.body, self?.name ?? null)),
    discussionId: null,
    pageId: row.pageId,
    threadId: null,
    decision: null,
    file: null,
    changes: null,
  }));
}

/** Somebody named in a review note who did not write what was reviewed. */
async function reviewMentionItems(scope: Scope): Promise<Draft[]> {
  const { actor } = scope;
  const rows = await getDatabase()
    .select({
      id: pageReviews.id,
      at: pageReviews.createdAt,
      reviewerLabel: pageReviews.reviewerLabel,
      note: pageReviews.note,
      pageId: pages.id,
      title: pages.title,
      spaceId: spaces.id,
      spaceKey: spaces.key,
    })
    .from(mentions)
    .innerJoin(pageReviews, eq(pageReviews.id, mentions.reviewId))
    .innerJoin(pages, eq(pages.id, pageReviews.pageId))
    .innerJoin(spaces, eq(spaces.id, pages.spaceId))
    .where(
      and(
        eq(mentions.workspaceId, scope.workspaceId),
        eq(mentions.actorType, actor.type),
        eq(mentions.actorId, actor.id),
        gt(mentions.createdAt, scope.since),
        isNull(pages.deletedAt),
        inSpaces(spaces.id, scope),
        // The author of the reviewed changes is told of the decision itself.
        sql`not exists (
          select 1 from page_revisions mine
          where mine.page_id = ${pageReviews.pageId}
            and mine.version > ${pageReviews.fromVersion}
            and mine.version <= ${pageReviews.toVersion}
            and mine.author_type = ${actor.type}
            and mine.author_id = ${actor.id}
        )`,
      ),
    )
    .orderBy(desc(mentions.createdAt))
    .limit(scope.limit);

  return rows.map((row) => ({
    kind: 'mention',
    id: row.id,
    at: row.at,
    space: { id: row.spaceId, key: row.spaceKey },
    by: { type: 'user', label: row.reviewerLabel },
    title: row.title,
    excerpt: excerptOf(row.note),
    discussionId: null,
    pageId: row.pageId,
    threadId: null,
    decision: null,
    file: null,
    changes: null,
  }));
}

async function discussionMessageItems(scope: Scope): Promise<Draft[]> {
  const { actor } = scope;
  const rows = await getDatabase()
    .select({
      id: discussionMessages.id,
      at: discussionMessages.createdAt,
      authorType: discussionMessages.authorType,
      authorLabel: discussionMessages.authorLabel,
      body: discussionMessages.body,
      discussionId: discussions.id,
      title: discussions.title,
      spaceId: spaces.id,
      spaceKey: spaces.key,
    })
    .from(discussionMessages)
    .innerJoin(discussions, eq(discussions.id, discussionMessages.discussionId))
    .innerJoin(spaces, eq(spaces.id, discussions.spaceId))
    .where(
      and(
        eq(discussionMessages.workspaceId, scope.workspaceId),
        gt(discussionMessages.createdAt, scope.since),
        gt(discussions.expiresAt, scope.now),
        inSpaces(discussions.spaceId, scope),
        or(ne(discussionMessages.authorType, actor.type), ne(discussionMessages.authorId, actor.id)),
        tookPartInDiscussion(scope, sql`${discussionMessages.createdAt}`),
      ),
    )
    .orderBy(desc(discussionMessages.createdAt))
    .limit(scope.limit);

  return rows.map((row) => ({
    kind: 'discussion.message',
    id: row.id,
    at: row.at,
    space: { id: row.spaceId, key: row.spaceKey },
    by: { type: row.authorType, label: row.authorLabel },
    title: row.title,
    excerpt: excerptOf(row.body),
    discussionId: row.discussionId,
    pageId: null,
    threadId: null,
    decision: null,
    file: null,
    changes: null,
  }));
}

async function discussionResolvedItems(scope: Scope): Promise<Draft[]> {
  const rows = await getDatabase()
    .select({
      id: discussions.id,
      at: discussions.resolvedAt,
      title: discussions.title,
      resolvedBy: discussions.resolvedBy,
      decisionPageId: discussions.decisionPageId,
      spaceId: spaces.id,
      spaceKey: spaces.key,
    })
    .from(discussions)
    .innerJoin(spaces, eq(spaces.id, discussions.spaceId))
    .where(
      and(
        eq(discussions.workspaceId, scope.workspaceId),
        isNotNull(discussions.resolvedAt),
        gt(discussions.resolvedAt, scope.since),
        gt(discussions.expiresAt, scope.now),
        inSpaces(discussions.spaceId, scope),
        // `resolved_by` holds an actor's id, or 'system' for the inactivity sweep.
        ne(discussions.resolvedBy, scope.actor.id),
        tookPartInDiscussion(scope, sql`${discussions.resolvedAt}`),
      ),
    )
    .orderBy(desc(discussions.resolvedAt))
    .limit(scope.limit);

  return rows.map((row) => ({
    kind: 'discussion.resolved',
    id: row.id,
    at: row.at ?? scope.now,
    space: { id: row.spaceId, key: row.spaceKey },
    by: null,
    title: row.title,
    excerpt: null,
    discussionId: row.id,
    pageId: row.decisionPageId,
    threadId: null,
    decision: row.resolvedBy === 'system' ? 'inactive' : row.decisionPageId === null ? 'resolved' : 'decided',
    file: null,
    changes: null,
  }));
}

/**
 * Replies in threads the actor is in, and new threads on a page the actor made,
 * wrote last or watches. One reading, because both are rows of `page_comments`.
 */
async function commentItems(scope: Scope): Promise<Draft[]> {
  const { actor } = scope;
  const root = alias(pageComments, 'root');

  const inMyThread = sql`(
    (${root.authorType} = ${actor.type} and ${root.authorId} = ${actor.id})
    or exists (
      select 1 from page_comments mine
      where mine.parent_id = ${pageComments.parentId}
        and mine.author_type = ${actor.type}
        and mine.author_id = ${actor.id}
        and mine.created_at < ${pageComments.createdAt}
    )
  )`;
  // Whoever wrote the version commented on, whoever made the page, and whoever watches it.
  const onMyPage = sql`(
    exists (
      select 1 from page_revisions mine
      where mine.page_id = ${pageComments.pageId}
        and mine.version = ${pageComments.version}
        and mine.author_type = ${actor.type}
        and mine.author_id = ${actor.id}
    )
    or (${pages.createdByType} = ${actor.type} and ${pages.createdById} = ${actor.id})
    or exists (
      select 1 from watches w
      where w.page_id = ${pageComments.pageId}
        and w.actor_type = ${actor.type}
        and w.actor_id = ${actor.id}
        and w.created_at < ${pageComments.createdAt}
    )
  )`;

  const rows = await getDatabase()
    .select({
      id: pageComments.id,
      at: pageComments.createdAt,
      parentId: pageComments.parentId,
      authorType: pageComments.authorType,
      authorLabel: pageComments.authorLabel,
      body: pageComments.body,
      pageId: pages.id,
      title: pages.title,
      spaceId: spaces.id,
      spaceKey: spaces.key,
    })
    .from(pageComments)
    .innerJoin(pages, eq(pages.id, pageComments.pageId))
    .innerJoin(spaces, eq(spaces.id, pages.spaceId))
    .leftJoin(root, eq(root.id, pageComments.parentId))
    .where(
      and(
        eq(pageComments.workspaceId, scope.workspaceId),
        gt(pageComments.createdAt, scope.since),
        isNull(pages.deletedAt),
        inSpaces(spaces.id, scope),
        or(ne(pageComments.authorType, actor.type), ne(pageComments.authorId, actor.id)),
        or(
          and(isNotNull(pageComments.parentId), inMyThread),
          and(isNull(pageComments.parentId), onMyPage),
        ),
      ),
    )
    .orderBy(desc(pageComments.createdAt))
    .limit(scope.limit);

  return rows.map((row) => ({
    kind: row.parentId === null ? 'comment.new' : 'comment.reply',
    id: row.id,
    at: row.at,
    space: { id: row.spaceId, key: row.spaceKey },
    by: { type: row.authorType, label: row.authorLabel },
    title: row.title,
    excerpt: excerptOf(row.body),
    discussionId: null,
    pageId: row.pageId,
    threadId: row.parentId ?? row.id,
    decision: null,
    file: null,
    changes: null,
  }));
}

async function reviewItems(scope: Scope): Promise<Draft[]> {
  const { actor } = scope;
  const reviewedMine = sql`exists (
    select 1 from page_revisions mine
    where mine.page_id = ${pageReviews.pageId}
      and mine.version > ${pageReviews.fromVersion}
      and mine.version <= ${pageReviews.toVersion}
      and mine.author_type = ${actor.type}
      and mine.author_id = ${actor.id}
  )`;

  const rows = await getDatabase()
    .select({
      id: pageReviews.id,
      at: pageReviews.createdAt,
      decision: pageReviews.decision,
      fromVersion: pageReviews.fromVersion,
      resultVersion: pageReviews.resultVersion,
      reviewerLabel: pageReviews.reviewerLabel,
      note: pageReviews.note,
      pageId: pages.id,
      title: pages.title,
      spaceId: spaces.id,
      spaceKey: spaces.key,
    })
    .from(pageReviews)
    .innerJoin(pages, eq(pages.id, pageReviews.pageId))
    .innerJoin(spaces, eq(spaces.id, pages.spaceId))
    .where(
      and(
        eq(pageReviews.workspaceId, scope.workspaceId),
        gt(pageReviews.createdAt, scope.since),
        // A declined page is in the trash, and that is the news.
        or(isNull(pages.deletedAt), and(eq(pageReviews.fromVersion, 0), eq(pageReviews.decision, 'reverted'))),
        inSpaces(spaces.id, scope),
        // Reviews are made by people; a person is not told of their own.
        actor.type === 'user' ? ne(pageReviews.reviewerId, actor.id) : undefined,
        reviewedMine,
      ),
    )
    .orderBy(desc(pageReviews.createdAt))
    .limit(scope.limit);

  return rows.map((row) => ({
    kind: 'review.decided',
    id: row.id,
    at: row.at,
    space: { id: row.spaceId, key: row.spaceKey },
    by: { type: 'user', label: row.reviewerLabel },
    title: row.title,
    // The reason a page was declined cannot be read anywhere else, so it is whole.
    excerpt: isDeclined(row) ? row.note : excerptOf(row.note),
    discussionId: null,
    pageId: row.pageId,
    threadId: null,
    decision: isDeclined(row) ? 'declined' : row.decision,
    file: null,
    changes: null,
  }));
}

/**
 * New versions of files on pages the actor watches, or in spaces they watch —
 * by somebody else. A version that restored an older one is news like any
 * other: what a download gets has changed.
 */
async function fileVersionItems(scope: Scope): Promise<Draft[]> {
  const { actor } = scope;
  const watched = sql`exists (
    select 1 from watches w
    where w.workspace_id = ${pageFileVersions.workspaceId}
      and w.actor_type = ${actor.type}
      and w.actor_id = ${actor.id}
      and (w.page_id = ${pages.id} or w.space_id = ${fileSpace})
      and w.created_at < ${pageFileVersions.createdAt}
  )`;

  const rows = await getDatabase()
    .select({
      id: pageFileVersions.id,
      at: pageFileVersions.createdAt,
      authorType: pageFileVersions.createdByType,
      authorLabel: pageFileVersions.createdByLabel,
      note: pageFileVersions.note,
      version: pageFileVersions.version,
      fileId: pageFiles.id,
      fileName: pageFiles.name,
      pageId: pages.id,
      title: pages.title,
      spaceId: spaces.id,
      spaceKey: spaces.key,
    })
    .from(pageFileVersions)
    .innerJoin(pageFiles, eq(pageFiles.id, pageFileVersions.fileId))
    .leftJoin(pages, eq(pages.id, pageFiles.pageId))
    .innerJoin(spaces, sql`${spaces.id} = ${fileSpace}`)
    .where(
      and(
        eq(pageFileVersions.workspaceId, scope.workspaceId),
        isNull(pageFiles.deletedAt),
        gt(pageFileVersions.createdAt, scope.since),
        isNull(pages.deletedAt),
        inSpaces(spaces.id, scope),
        or(ne(pageFileVersions.createdByType, actor.type), ne(pageFileVersions.createdById, actor.id)),
        watched,
      ),
    )
    .orderBy(desc(pageFileVersions.createdAt))
    .limit(scope.limit);

  return rows.map((row) => ({
    kind: 'file.version',
    id: row.id,
    at: row.at,
    space: { id: row.spaceId, key: row.spaceKey },
    by: { type: row.authorType, label: row.authorLabel },
    title: row.title ?? row.fileName,
    excerpt: excerptOf(row.note),
    discussionId: null,
    pageId: row.pageId,
    threadId: null,
    decision: null,
    file: { id: row.fileId, name: row.fileName, version: row.version },
    changes: null,
  }));
}

/**
 * Changes to pages the actor watches — the page itself, not a whole space:
 * watching a space is for its files, and every edit in a space an agent works
 * in would bury everything else. However many versions somebody else wrote,
 * a page is one item, carrying the latest of them and how many there were
 * since the window opened, so twenty writes by an agent in a morning are one
 * line to read.
 */
async function pageChangeItems(scope: Scope): Promise<Draft[]> {
  const { actor } = scope;
  const visible =
    scope.spaceIds === null
      ? sql`true`
      : scope.spaceIds.length === 0
        ? sql`false`
        : sql`p.space_id in (${sql.join(scope.spaceIds.map((id) => sql`${id}`), sql`, `)})`;

  const rows = await getDatabase().execute<{
    id: string;
    page_id: string;
    version: number;
    at: Date | string;
    author_type: 'user' | 'agent';
    label: string | null;
    title: string;
    space_id: string;
    space_key: string;
    changes: number | string;
  }>(sql`
    select * from (
      select distinct on (r.page_id)
        r.id, r.page_id, r.version, r.created_at as at, r.author_type,
        coalesce(u.name, t.name) as label,
        p.title, s.id as space_id, s.key as space_key,
        count(*) over (partition by r.page_id) as changes
      from page_revisions r
      join pages p on p.id = r.page_id
      join spaces s on s.id = p.space_id
      left join "user" u on r.author_type = 'user' and u.id = r.author_id
      left join agent_tokens t on r.author_type = 'agent' and t.id::text = r.author_id
      where p.workspace_id = ${scope.workspaceId}
        and p.deleted_at is null
        and r.created_at > ${scope.since.toISOString()}::timestamptz
        and not (r.author_type = ${actor.type} and r.author_id = ${actor.id})
        and ${visible}
        and exists (
          select 1 from watches w
          where w.workspace_id = p.workspace_id
            and w.actor_type = ${actor.type}
            and w.actor_id = ${actor.id}
            and w.page_id = p.id
            -- Only what happened after the watch began: watching is not a
            -- request for the page's history.
            and w.created_at < r.created_at
        )
      order by r.page_id, r.created_at desc, r.version desc
    ) latest
    order by at desc
    limit ${scope.limit}
  `);

  return rows.map((row) => ({
    kind: 'page.updated',
    id: row.id,
    at: row.at instanceof Date ? row.at : new Date(row.at),
    space: { id: row.space_id, key: row.space_key },
    by: { type: row.author_type, label: row.label ?? (row.author_type === 'agent' ? 'an agent' : 'someone') },
    title: row.title,
    excerpt: null,
    discussionId: null,
    pageId: row.page_id,
    threadId: null,
    decision: null,
    file: null,
    changes: { count: Number(row.changes), version: row.version },
  }));
}
