import 'server-only';

import { and, asc, count, desc, eq, gt, isNotNull, isNull, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { claims, pageFiles, pages } from '@clewwiki/db';

import { recordAudit } from '../audit';
import { acquireClaim, releaseClaim } from '../claims/service';
import type { ClaimActor } from '../claims/service';
import { getDatabase } from '../db';
import type { DbExecutor } from '../db';
import { fileSpace } from '../files/service';
import { resolveActors } from '../reviews/service';
import { PageServiceError } from './errors';
import { likePrefixPattern } from './paths';
import { requirePage, updatePage } from './service';
import type { PageActor, PageRecord } from './service';

/**
 * Where pages are, apart from what is in them: their order among their
 * siblings, the archive and the trash.
 */

export const below = (page: { spaceId: string; id: string; path: string }): SQL =>
  sql`(${pages.spaceId} = ${page.spaceId} and (${pages.id} = ${page.id} or ${pages.path} like ${likePrefixPattern(page.path)} escape '\\'))`;

export interface PlacePageInput {
  workspaceId: string;
  pageId: string;
  /** The page to put it under, `null` for the top. Omitted, it stays under its parent. */
  parentId?: string | null;
  /**
   * The sibling it comes right after, `null` for the first place. Omitted, a
   * page that changes its parent goes to the end and any other stays.
   */
  after?: string | null;
  actor: ClaimActor;
}

/**
 * Puts a page somewhere else in its space's tree: under another page, or in
 * another order among its siblings.
 *
 * A new parent changes the page's address, so it is written like any other
 * change to the page — under a claim, taken and released here, and as a version
 * in the history. The order alone changes no page and needs neither.
 */
export async function placePage(input: PlacePageInput): Promise<PageRecord> {
  let page = await requirePage(input.workspaceId, input.pageId);
  if (page.archivedAt !== null) {
    throw new PageServiceError('conflict', 'This page is archived; take it out of the archive to move it', {
      reason: 'page_archived',
      page_id: page.id,
    });
  }

  if (input.parentId !== undefined && input.parentId !== page.parentId) {
    const { claim, created } = await acquireClaim({
      workspaceId: input.workspaceId,
      pageId: page.id,
      actor: input.actor,
    });
    try {
      page = await updatePage({
        workspaceId: input.workspaceId,
        pageId: page.id,
        actor: { type: input.actor.type, id: input.actor.id },
        parentId: input.parentId,
        claimId: claim.id,
        baseContentHash: claim.baseContentHash,
      });
    } finally {
      if (created) {
        await releaseClaim({ workspaceId: input.workspaceId, claimId: claim.id, actor: input.actor }).catch(
          (error: unknown) => console.error('[pages] claim could not be released', error),
        );
      }
    }
  }
  if (input.after === undefined) return page;
  if (input.after === page.id) throw new PageServiceError('validation', 'A page cannot come after itself');

  const { after } = input;
  await getDatabase().transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`order:${page.spaceId}:${page.parentId ?? ''}`}, 0))`,
    );
    // Archived siblings keep their numbers in step, so a page that comes back
    // from the archive is where it was.
    const siblings = await tx
      .select({ id: pages.id })
      .from(pages)
      .where(
        and(
          eq(pages.workspaceId, input.workspaceId),
          eq(pages.spaceId, page.spaceId),
          page.parentId === null ? isNull(pages.parentId) : eq(pages.parentId, page.parentId),
          isNull(pages.deletedAt),
        ),
      )
      .orderBy(sql`${pages.position} asc nulls last`, asc(pages.path));
    const order = siblings.map((row) => row.id).filter((id) => id !== page.id);
    const index = after === null ? 0 : order.indexOf(after) + 1;
    if (after !== null && index === 0) {
      throw new PageServiceError('conflict', 'The page to put it after is not under the same parent', {
        reason: 'not_a_sibling',
        after,
      });
    }
    order.splice(index, 0, page.id);
    await tx.execute(sql`
      update pages set position = o.n
      from unnest(array[${sql.join(order.map((id) => sql`${id}::uuid`), sql`, `)}]) with ordinality as o(id, n)
      where pages.id = o.id and pages.position is distinct from o.n
    `);
    await recordAudit(
      {
        workspaceId: input.workspaceId,
        actorType: input.actor.type,
        actorId: input.actor.id,
        action: 'page.ordered',
        target: page.id,
        metadata: { parentId: page.parentId, after },
      },
      tx,
    );
  });
  return page;
}

/** Refuses while somebody else is at work on the page or below it. */
async function refuseHeld(tx: DbExecutor, page: PageRecord, actor: PageActor): Promise<void> {
  const held = await tx
    .select({ holderType: claims.holderType, holderId: claims.holderId, holderLabel: claims.holderLabel, pageId: claims.pageId })
    .from(claims)
    .innerJoin(pages, eq(pages.id, claims.pageId))
    .where(and(eq(claims.workspaceId, page.workspaceId), isNull(claims.releasedAt), gt(claims.expiresAt, new Date()), below(page)));
  const others = held.filter((claim) => claim.holderType !== actor.type || claim.holderId !== actor.id);
  if (others.length > 0) {
    throw new PageServiceError('conflict', 'Somebody else holds a claim on this page or below it', {
      reason: 'claimed',
      claims: others.map((claim) => ({ page_id: claim.pageId, held_by: claim.holderLabel, actor_type: claim.holderType })),
    });
  }
}

/** How many pages go along when this one is put away or deleted. */
export async function countPagesBelow(page: { workspaceId: string; spaceId: string; id: string; path: string }): Promise<number> {
  const [row] = await getDatabase()
    .select({ count: count() })
    .from(pages)
    .where(and(eq(pages.workspaceId, page.workspaceId), isNull(pages.deletedAt), below(page)));
  return Math.max(0, (row?.count ?? 0) - 1);
}

/** Puts a page and everything below it in the archive: readable, out of the tree and of search. */
export async function archivePage(input: {
  workspaceId: string;
  pageId: string;
  actor: PageActor;
}): Promise<{ archived: number }> {
  return getDatabase().transaction(async (tx) => {
    const page = await requirePage(input.workspaceId, input.pageId, tx);
    if (page.archivedAt !== null) return { archived: 0 };
    await refuseHeld(tx, page, input.actor);
    const now = new Date();
    const rows = await tx
      .update(pages)
      .set({ archivedAt: now })
      .where(and(eq(pages.workspaceId, input.workspaceId), isNull(pages.deletedAt), isNull(pages.archivedAt), below(page)))
      .returning({ id: pages.id });
    await recordAudit(
      {
        workspaceId: input.workspaceId,
        actorType: input.actor.type,
        actorId: input.actor.id,
        action: 'page.archived',
        target: page.id,
        metadata: { path: page.path, descendants: rows.length - 1 },
      },
      tx,
    );
    return { archived: rows.length };
  });
}

/** Takes a page out of the archive with what was archived along with it. */
export async function unarchivePage(input: {
  workspaceId: string;
  pageId: string;
  actor: PageActor;
}): Promise<{ unarchived: number }> {
  return getDatabase().transaction(async (tx) => {
    const page = await requirePage(input.workspaceId, input.pageId, tx);
    if (page.archivedAt === null) return { unarchived: 0 };
    if (page.parentId !== null) {
      const parent = await requirePage(input.workspaceId, page.parentId, tx);
      if (parent.archivedAt !== null) {
        throw new PageServiceError('conflict', 'The page above it is archived; take that one out first', {
          reason: 'parent_archived',
          parent_id: parent.id,
          parent_title: parent.title,
        });
      }
    }
    const rows = await tx
      .update(pages)
      .set({ archivedAt: null })
      .where(
        and(
          eq(pages.workspaceId, input.workspaceId),
          isNull(pages.deletedAt),
          eq(pages.archivedAt, page.archivedAt),
          below(page),
        ),
      )
      .returning({ id: pages.id });
    await recordAudit(
      {
        workspaceId: input.workspaceId,
        actorType: input.actor.type,
        actorId: input.actor.id,
        action: 'page.unarchived',
        target: page.id,
        metadata: { path: page.path, descendants: rows.length - 1 },
      },
      tx,
    );
    return { unarchived: rows.length };
  });
}

export interface PutAwayEntry {
  kind: 'page' | 'file';
  id: string;
  title: string;
  /** Where it was: a page's path, a file's folder, or the title of a file's page. */
  place: string;
  /** Pages that went, and come back, with it. */
  pagesBelow: number;
  at: Date;
  by: { type: 'user' | 'agent'; id: string; label: string } | null;
}

/** How many entries one screen or answer holds; the newest come first. */
export const MAX_PUT_AWAY = 200;

async function listPutAwayPages(
  workspaceId: string,
  spaceId: string,
  column: 'deleted_at' | 'archived_at',
): Promise<Array<Omit<PutAwayEntry, 'by'> & { byType: 'user' | 'agent' | null; byId: string | null }>> {
  const at = sql.raw(column);
  // Only the page somebody chose: those below it went at the same moment.
  const rows = await getDatabase().execute<{
    id: string;
    title: string;
    path: string;
    at: string | Date;
    by_type: 'user' | 'agent' | null;
    by_id: string | null;
    below: number;
  }>(sql`
    select p.id, p.title, p.path, p.${at} as at, p.deleted_by_type as by_type, p.deleted_by_id as by_id,
           (select count(*)::int from pages c
             where c.space_id = p.space_id and c.${at} = p.${at} and starts_with(c.path, p.path || '/')
               ${column === 'archived_at' ? sql`and c.deleted_at is null` : sql``}) as below
    from pages p
    where p.workspace_id = ${workspaceId} and p.space_id = ${spaceId} and p.${at} is not null
      ${column === 'archived_at' ? sql`and p.deleted_at is null` : sql``}
      and not exists (
        select 1 from pages q
        where q.space_id = p.space_id and q.${at} = p.${at} and starts_with(p.path, q.path || '/')
      )
    order by p.${at} desc, p.path
    limit ${MAX_PUT_AWAY}
  `);
  return rows.map((row) => ({
    kind: 'page' as const,
    id: row.id,
    title: row.title,
    place: row.path,
    pagesBelow: Number(row.below),
    at: new Date(row.at),
    byType: row.by_type,
    byId: row.by_id,
  }));
}

/** The archived pages of a space, newest first. */
export async function listArchivedPages(workspaceId: string, spaceId: string): Promise<PutAwayEntry[]> {
  const rows = await listPutAwayPages(workspaceId, spaceId, 'archived_at');
  return rows.map(({ byType: _type, byId: _id, ...row }) => ({ ...row, by: null }));
}

/** What is in the trash of a space: pages, and files deleted on their own. */
export async function listTrash(workspaceId: string, spaceId: string): Promise<PutAwayEntry[]> {
  const [pageRows, fileRows] = await Promise.all([
    listPutAwayPages(workspaceId, spaceId, 'deleted_at'),
    getDatabase()
      .select({
        id: pageFiles.id,
        name: pageFiles.name,
        folder: pageFiles.folder,
        pageTitle: pages.title,
        at: pageFiles.deletedAt,
        byType: pageFiles.deletedByType,
        byId: pageFiles.deletedById,
        byLabel: pageFiles.deletedByLabel,
      })
      .from(pageFiles)
      .leftJoin(pages, eq(pages.id, pageFiles.pageId))
      .where(
        and(
          eq(pageFiles.workspaceId, workspaceId),
          sql`${fileSpace} = ${spaceId}`,
          isNotNull(pageFiles.deletedAt),
          // Those of a page in the trash come back, or go, with the page.
          isNull(pages.deletedAt),
        ),
      )
      .orderBy(desc(pageFiles.deletedAt))
      .limit(MAX_PUT_AWAY),
  ]);
  const nameOf = await resolveActors(
    workspaceId,
    pageRows.flatMap((row) => (row.byType && row.byId ? [{ type: row.byType, id: row.byId }] : [])),
  );
  return [
    ...pageRows.map(({ byType, byId, ...row }) => ({
      ...row,
      by: byType && byId ? nameOf({ type: byType, id: byId }) : null,
    })),
    ...fileRows.map((row) => ({
      kind: 'file' as const,
      id: row.id,
      title: row.name,
      place: row.pageTitle ?? row.folder,
      pagesBelow: 0,
      at: row.at as Date,
      by: row.byType && row.byId ? { type: row.byType, id: row.byId, label: row.byLabel ?? row.byId } : null,
    })),
  ]
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, MAX_PUT_AWAY);
}

/** A page in the trash, or `null`: what a handler checks before it restores or purges. */
export async function getDeletedPage(workspaceId: string, pageId: string) {
  const [row] = await getDatabase()
    .select({
      id: pages.id,
      spaceId: pages.spaceId,
      title: pages.title,
      deletedByType: pages.deletedByType,
      deletedById: pages.deletedById,
    })
    .from(pages)
    .where(and(eq(pages.id, pageId), eq(pages.workspaceId, workspaceId), isNotNull(pages.deletedAt)))
    .limit(1);
  return row ?? null;
}

/**
 * Deletes a page in the trash for good: its history, comments, images and
 * files, and every deleted page below it. Live pages are never touched.
 */
export async function purgePage(input: {
  workspaceId: string;
  pageId: string;
  actor: PageActor;
}): Promise<{ purged: number }> {
  return getDatabase().transaction(async (tx) => {
    const [page] = await tx
      .select({ id: pages.id, path: pages.path, title: pages.title, spaceId: pages.spaceId })
      .from(pages)
      .where(and(eq(pages.id, input.pageId), eq(pages.workspaceId, input.workspaceId), isNotNull(pages.deletedAt)))
      .limit(1)
      .for('update');
    if (!page) throw new PageServiceError('not_found', 'Page not found');

    const doomed = await tx.execute<{ id: string }>(sql`
      with recursive tree(id) as (
        select p.id from pages p, pages root
        where root.id = ${page.id} and p.workspace_id = root.workspace_id and p.space_id = root.space_id
          and p.deleted_at = root.deleted_at and (p.id = root.id or starts_with(p.path, root.path || '/'))
        union
        select c.id from pages c join tree on c.parent_id = tree.id where c.deleted_at is not null
      )
      select id from tree
    `);
    const ids = sql.join(doomed.map((row) => sql`${row.id}::uuid`), sql`, `);
    // As for a file: the sweep waits an hour from now before it takes the bytes.
    await tx.execute(sql`
      update file_blobs set touched_at = now()
      where workspace_id = ${input.workspaceId} and sha256 in (
        select v.sha256 from page_file_versions v join page_files f on f.id = v.file_id
        where f.workspace_id = ${input.workspaceId} and f.page_id in (${ids})
      )`);
    await tx.execute(sql`delete from pages where id in (${ids})`);
    await recordAudit(
      {
        workspaceId: input.workspaceId,
        actorType: input.actor.type,
        actorId: input.actor.id,
        action: 'page.purged',
        target: page.id,
        metadata: { path: page.path, title: page.title, descendants: doomed.length - 1 },
      },
      tx,
    );
    return { purged: doomed.length };
  });
}
