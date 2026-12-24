import 'server-only';

import { and, asc, eq, inArray, isNull, not, sql } from 'drizzle-orm';
import { pageLinkIds, pages, spaces } from '@clewwiki/db';

import { getDatabase } from '../db';
import { below } from './places';

/** Enough to look through; a page linked from more is not worth listing. */
export const BACKLINK_LIMIT = 200;

export interface Backlink {
  pageId: string;
  title: string;
  path: string;
  kind: 'technical' | 'human';
  spaceKey: string;
  spaceName: string;
  archived: boolean;
}

/**
 * The pages whose text links to this one, or to a file of it.
 *
 * With `subtree` the question is the one asked before a deletion: who links to
 * this page or anything below it, not counting the pages that go along. Only
 * spaces the reader can see are searched, so the answer never names a hidden
 * page. `spaceIds` is null for somebody who sees every space.
 */
export async function listBacklinks(
  page: { workspaceId: string; spaceId: string; id: string; path: string },
  { spaceIds, subtree = false }: { spaceIds: string[] | null; subtree?: boolean },
): Promise<Backlink[]> {
  if (spaceIds !== null && spaceIds.length === 0) return [];
  const db = getDatabase();
  const targets = subtree
    ? (
        await db
          .select({ id: pages.id })
          .from(pages)
          .where(and(eq(pages.workspaceId, page.workspaceId), isNull(pages.deletedAt), below(page)))
      ).map((row) => row.id)
    : [page.id];
  if (targets.length === 0) return [];

  return db
    .select({
      pageId: pages.id,
      title: pages.title,
      path: pages.path,
      kind: pages.kind,
      spaceKey: spaces.key,
      spaceName: spaces.name,
      archived: sql<boolean>`${pages.archivedAt} is not null`,
    })
    .from(pages)
    .innerJoin(spaces, eq(spaces.id, pages.spaceId))
    .where(
      and(
        eq(pages.workspaceId, page.workspaceId),
        isNull(pages.deletedAt),
        spaceIds === null ? undefined : inArray(pages.spaceId, spaceIds),
        subtree ? not(below(page)!) : sql`${pages.id} <> ${page.id}`,
        sql`${pageLinkIds(pages.body)} && ${sql.param(`{${targets.join(',')}}`)}::text[]`,
      ),
    )
    .orderBy(asc(pages.title), asc(pages.id))
    .limit(BACKLINK_LIMIT);
}
