import 'server-only';

import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { pages, spaces } from '@clewwiki/db';
import type { ActorKind } from '@clewwiki/db';

import { recordAudit } from '../audit';
import { getDatabase } from '../db';
import { resolveActors } from '../reviews/service';
import type { ActorRef, Reviewer } from '../reviews/service';
import { PageServiceError } from './errors';
import { refuseArchived, requirePage } from './service';

/** What was written lately, across spaces, and what nobody has touched for long. */

const DAY_MS = 86_400_000;

export interface ChangedPage {
  id: string;
  title: string;
  space: { id: string; key: string; name: string };
  /** Versions written in the period, and the lines they added and removed. */
  versions: number;
  added: number;
  removed: number;
  /** The first of them: comparing from the version before shows the whole period. */
  firstVersion: number;
  version: number;
  at: Date;
  /** The last one to write first. */
  authors: ActorRef[];
}

export interface ChangedPagesQuery {
  workspaceId: string;
  /** The spaces to read; the caller passes only those the viewer can see. */
  spaceIds: readonly string[];
  days: number;
  authorType?: ActorKind;
  limit: number;
  offset?: number;
}

type AuthorRow = { type: ActorKind; id: string };

/** One row per page with versions written in the last `days`, the latest first. */
export async function listPagesChangedSince(query: ChangedPagesQuery): Promise<ChangedPage[]> {
  if (query.spaceIds.length === 0) return [];
  const since = new Date(Date.now() - query.days * DAY_MS).toISOString();
  const rows = await getDatabase().execute<{
    id: string;
    title: string;
    space_id: string;
    space_key: string;
    space_name: string;
    versions: number;
    added: number;
    removed: number;
    first_version: number;
    version: number;
    at: string | Date;
    authors: AuthorRow[];
  }>(sql`
    select p.id, p.title, s.id as space_id, s.key as space_key, s.name as space_name, p.version,
      count(*)::int as versions,
      coalesce(sum(r.lines_added), 0)::int as added,
      coalesce(sum(r.lines_removed), 0)::int as removed,
      min(r.version)::int as first_version,
      max(r.created_at) as at,
      json_agg(json_build_object('type', r.author_type, 'id', r.author_id) order by r.version desc) as authors
    from page_revisions r
    join pages p on p.id = r.page_id
    join spaces s on s.id = p.space_id
    where p.workspace_id = ${query.workspaceId}::uuid
      and p.space_id in (${sql.join(query.spaceIds.map((id) => sql`${id}::uuid`), sql`, `)})
      and p.deleted_at is null
      and p.archived_at is null
      and r.created_at >= ${since}::timestamptz
      ${query.authorType ? sql`and r.author_type = ${query.authorType}` : sql``}
    group by p.id, s.id
    order by max(r.created_at) desc, p.id
    limit ${query.limit} offset ${query.offset ?? 0}
  `);
  const nameOf = await resolveActors(query.workspaceId, [...rows].flatMap((row) => row.authors));
  return [...rows].map((row) => {
    const seen = new Map(row.authors.map((author) => [`${author.type}:${author.id}`, author]));
    return {
      id: row.id,
      title: row.title,
      space: { id: row.space_id, key: row.space_key, name: row.space_name },
      versions: row.versions,
      added: row.added,
      removed: row.removed,
      firstVersion: row.first_version,
      version: row.version,
      at: new Date(row.at),
      authors: [...seen.values()].map(nameOf),
    };
  });
}

export interface StalePage {
  id: string;
  title: string;
  version: number;
  /** When its text was last written, by whom. For an imported one, when it was last changed where it came from. */
  at: Date;
  by: ActorRef;
  /** When somebody last said it was still right, if ever. */
  confirmedAt: Date | null;
}

const lastWritten = sql<string>`(select max(coalesce(r.written_at, r.created_at)) from page_revisions r where r.page_id = "pages"."id")`;

/** Pages of a space neither written nor confirmed in the last `days`, the oldest first. */
export async function listStalePages(input: {
  workspaceId: string;
  spaceId: string;
  days: number;
  limit: number;
}): Promise<StalePage[]> {
  const before = new Date(Date.now() - input.days * DAY_MS).toISOString();
  // The greater of the two; a page nobody confirmed has only the first.
  const known = sql`greatest(${lastWritten}, ${pages.confirmedAt})`;
  const rows = await getDatabase()
    .select({
      id: pages.id,
      title: pages.title,
      version: pages.version,
      at: lastWritten,
      type: pages.updatedByType,
      byId: pages.updatedById,
      confirmedAt: pages.confirmedAt,
    })
    .from(pages)
    .where(
      and(
        eq(pages.workspaceId, input.workspaceId),
        eq(pages.spaceId, input.spaceId),
        isNull(pages.deletedAt),
        isNull(pages.archivedAt),
        sql`${known} < ${before}::timestamptz`,
      ),
    )
    .orderBy(known, pages.id)
    .limit(input.limit);
  const nameOf = await resolveActors(input.workspaceId, rows.map((row) => ({ type: row.type, id: row.byId })));
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    version: row.version,
    at: new Date(row.at),
    by: nameOf({ type: row.type, id: row.byId }),
    confirmedAt: row.confirmedAt,
  }));
}

/**
 * Records that a person read the page and it is still right. The text and its
 * history stay as they are; the next version makes the mark a thing of the past.
 */
export async function confirmPage(input: { workspaceId: string; pageId: string; version: number; person: Reviewer }): Promise<Date> {
  return getDatabase().transaction(async (tx) => {
    const page = await requirePage(input.workspaceId, input.pageId, tx);
    refuseArchived(page);
    const now = new Date();
    const updated = await tx
      .update(pages)
      .set({ confirmedAt: now, confirmedById: input.person.id })
      .where(and(eq(pages.id, page.id), eq(pages.version, input.version), isNull(pages.deletedAt)))
      .returning({ id: pages.id });
    if (updated.length === 0) {
      throw new PageServiceError('stale_base', 'The page has changed since. Read the new version before confirming it.', {
        current_version: page.version,
      });
    }
    await recordAudit(
      {
        workspaceId: input.workspaceId,
        actorType: 'user',
        actorId: input.person.id,
        action: 'page.confirmed',
        target: page.id,
        metadata: { path: page.path, version: page.version },
      },
      tx,
    );
    return now;
  });
}

/** Spaces that are in use, of those the viewer can see. */
export async function listOpenSpaces(workspaceId: string, spaceIds: readonly string[] | null) {
  if (spaceIds !== null && spaceIds.length === 0) return [];
  return getDatabase()
    .select({ id: spaces.id, key: spaces.key, name: spaces.name })
    .from(spaces)
    .where(
      and(
        eq(spaces.workspaceId, workspaceId),
        isNull(spaces.archivedAt),
        spaceIds === null ? undefined : inArray(spaces.id, [...spaceIds]),
      ),
    )
    .orderBy(spaces.name);
}
