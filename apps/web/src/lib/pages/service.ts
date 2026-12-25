import 'server-only';

import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { claims, pageComments, pageRevisions, pageReviews, pages, spaces } from '@clewwiki/db';
import type { SQL } from 'drizzle-orm';
import { diffText, splitLines } from '@clewwiki/content/diff';
import { isUnspaced, unspacedWords } from '@clewwiki/content/scripts';
import type { ActorKind, PageKind, RevisionOrigin } from '@clewwiki/db';

import { computeContentHash } from './content';
import { assertValidContentBlocks } from './content-blocks';
import { PageServiceError, isPageServiceError } from './errors';
import {
  InvalidPathError,
  isDescendantPath,
  joinPath,
  lastSegment,
  likePrefixPattern,
  normalizePath,
  parentPathOf,
} from './paths';
import { alternativesOf, searchTerms } from './search-terms';
import { generateSegment, withNumericSuffix } from './slug';
import { recordAudit } from '../audit';
import {
  advanceClaimBaseHash,
  followSections,
  releaseClaimsForPages,
  refuseOverOthersClaims,
  requireClaimForWrite,
} from '../claims/service';
import { getDatabase } from '../db';
import { recordMentions } from '../mentions/service';
import { attachUploadedImages } from '../images/attach';
import type { DbExecutor, Transaction } from '../db';
import { locateSections, renamedSections, replaceSection, sectionCovers } from './section-edit';

/**
 * The page service.
 *
 * Every REST handler and every server component goes through this module, so
 * the rules that matter — workspace scoping, the revision written with each
 * write, the audit row committed in the same transaction as the write it
 * records — exist in exactly one place and cannot be forgotten by one caller.
 *
 * Every function takes the caller's `workspaceId` as its first argument and
 * puts it in the SQL predicate rather than checking it afterwards, so a page
 * belonging to another workspace is invisible rather than merely forbidden.
 *
 * Pages belong to exactly one space, and everything that works on a tree — a
 * path lookup, a move, a subtree delete or restore, a pairing — stays inside
 * the page's space, because the same path can exist once per space. A page is
 * found by id across the workspace; whether the caller may see that page's
 * space is the handler's check, written out next to the workspace check.
 */

export interface PageActor {
  type: ActorKind;
  id: string;
  /** Whose token an agent writes with: all of a person's agents share one allowance. */
  ownerId?: string;
}

export interface PageRecord {
  id: string;
  workspaceId: string;
  spaceId: string;
  parentId: string | null;
  path: string;
  title: string;
  kind: PageKind;
  linkedPageId: string | null;
  body: string;
  summary: string | null;
  contentHash: string;
  version: number;
  createdByType: ActorKind;
  createdById: string;
  updatedByType: ActorKind;
  updatedById: string;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
  archivedAt: Date | null;
  confirmedAt: Date | null;
  confirmedById: string | null;
}

/**
 * Explicit column list: `search_vector` is maintained by PostgreSQL and is
 * large, and nothing outside the search query has any use for it.
 */
export const pageColumns = {
  id: pages.id,
  workspaceId: pages.workspaceId,
  spaceId: pages.spaceId,
  parentId: pages.parentId,
  path: pages.path,
  title: pages.title,
  kind: pages.kind,
  linkedPageId: pages.linkedPageId,
  body: pages.body,
  summary: pages.summary,
  contentHash: pages.contentHash,
  version: pages.version,
  createdByType: pages.createdByType,
  createdById: pages.createdById,
  updatedByType: pages.updatedByType,
  updatedById: pages.updatedById,
  createdAt: pages.createdAt,
  updatedAt: pages.updatedAt,
  deletedAt: pages.deletedAt,
  archivedAt: pages.archivedAt,
  confirmedAt: pages.confirmedAt,
  confirmedById: pages.confirmedById,
} as const;

const UNIQUE_VIOLATION = '23505';

/**
 * Recognises a unique-constraint violation.
 *
 * The driver's error is wrapped by the query layer, so the SQLSTATE code sits
 * on the cause rather than on the error handed to us — checking only the outer
 * error turns "this path is taken" into an opaque 500.
 */
export function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current !== null && current !== undefined; depth += 1) {
    if (
      typeof current === 'object' &&
      'code' in current &&
      (current as { code?: unknown }).code === UNIQUE_VIOLATION
    ) {
      return true;
    }
    current = typeof current === 'object' ? (current as { cause?: unknown }).cause : undefined;
  }
  return false;
}

/** Turns a path rejection into the validation error the API answers with. */
export function toServiceError(error: unknown): Error {
  if (error instanceof InvalidPathError) {
    return new PageServiceError('validation', error.message);
  }
  return error instanceof Error ? error : new Error(String(error));
}

/** An archived page is read, not written, and nothing is put under it. */
export function refuseArchived(page: { id: string; archivedAt: Date | null }, role: 'page' | 'parent' = 'page'): void {
  if (page.archivedAt === null) return;
  throw new PageServiceError(
    'conflict',
    role === 'page'
      ? 'This page is archived; take it out of the archive to change it'
      : 'The parent page is archived and takes no new pages',
    { reason: 'page_archived', page_id: page.id },
  );
}

/* ------------------------------------------------------------------ */
/* Reads                                                               */
/* ------------------------------------------------------------------ */

export async function getPageById(
  workspaceId: string,
  pageId: string,
  executor: DbExecutor = getDatabase(),
): Promise<PageRecord | null> {
  const [row] = await executor
    .select(pageColumns)
    .from(pages)
    .where(
      and(eq(pages.id, pageId), eq(pages.workspaceId, workspaceId), isNull(pages.deletedAt)),
    )
    .limit(1);
  return row ?? null;
}

export async function getPageByPath(
  workspaceId: string,
  spaceId: string,
  path: string,
  executor: DbExecutor = getDatabase(),
): Promise<PageRecord | null> {
  let normalized: string;
  try {
    normalized = normalizePath(path);
  } catch (error) {
    throw toServiceError(error);
  }

  const [row] = await executor
    .select(pageColumns)
    .from(pages)
    .where(
      and(
        eq(pages.path, normalized),
        eq(pages.workspaceId, workspaceId),
        eq(pages.spaceId, spaceId),
        isNull(pages.deletedAt),
      ),
    )
    .limit(1);
  return row ?? null;
}

/**
 * The space a page belongs to, deleted or not. Handlers that reach a page
 * through something else — a claim, an anchor — use it to apply the space
 * check to the page behind the resource.
 */
export async function getPageSpaceId(
  workspaceId: string,
  pageId: string,
  executor: DbExecutor = getDatabase(),
): Promise<string | null> {
  const [row] = await executor
    .select({ spaceId: pages.spaceId })
    .from(pages)
    .where(and(eq(pages.id, pageId), eq(pages.workspaceId, workspaceId)))
    .limit(1);
  return row?.spaceId ?? null;
}

/**
 * The live pages above `page`, root first. One query over the path prefixes,
 * for breadcrumbs.
 */
export async function getAncestors(
  workspaceId: string,
  page: Pick<PageRecord, 'spaceId' | 'path'>,
): Promise<Array<Pick<PageRecord, 'id' | 'title' | 'path'>>> {
  const prefixes: string[] = [];
  let current = parentPathOf(page.path);
  while (current !== null) {
    prefixes.push(current);
    current = parentPathOf(current);
  }
  if (prefixes.length === 0) return [];

  const db = getDatabase();
  const rows = await db
    .select({ id: pages.id, title: pages.title, path: pages.path })
    .from(pages)
    .where(
      and(
        eq(pages.workspaceId, workspaceId),
        eq(pages.spaceId, page.spaceId),
        isNull(pages.deletedAt),
        inArray(pages.path, prefixes),
      ),
    );
  return rows.sort((a, b) => a.path.length - b.path.length);
}

/** Loads a page or fails with the `not_found` the handlers hand straight back. */
export async function requirePage(
  workspaceId: string,
  pageId: string,
  executor: DbExecutor = getDatabase(),
): Promise<PageRecord> {
  const page = await getPageById(workspaceId, pageId, executor);
  if (!page) {
    throw new PageServiceError('not_found', 'Page not found');
  }
  return page;
}

export interface ListPagesOptions {
  /** Only pages in this space. */
  spaceId?: string;
  /** Only pages in these spaces; an empty list matches nothing. */
  spaceIds?: readonly string[];
  /** `null` lists the roots; omit to list every page. */
  parentId?: string | null;
  kind?: PageKind;
  /** Archived pages too; they are left out otherwise. */
  includeArchived?: boolean;
  limit?: number;
  /** Path order (the default, a parent before its children) or newest first. */
  orderBy?: 'path' | 'updated';
}

export async function listPages(
  workspaceId: string,
  options: ListPagesOptions = {},
): Promise<PageRecord[]> {
  if (options.spaceIds && options.spaceIds.length === 0) return [];
  const db = getDatabase();
  const filters = [eq(pages.workspaceId, workspaceId), isNull(pages.deletedAt)];

  if (!options.includeArchived) filters.push(isNull(pages.archivedAt));
  if (options.spaceId) filters.push(eq(pages.spaceId, options.spaceId));
  if (options.spaceIds) filters.push(inArray(pages.spaceId, [...options.spaceIds]));
  if (options.parentId === null) {
    filters.push(isNull(pages.parentId));
  } else if (typeof options.parentId === 'string') {
    filters.push(eq(pages.parentId, options.parentId));
  }
  if (options.kind) {
    filters.push(eq(pages.kind, options.kind));
  }

  return db
    .select(pageColumns)
    .from(pages)
    .where(and(...filters))
    .orderBy(options.orderBy === 'updated' ? desc(pages.updatedAt) : asc(pages.path))
    .limit(options.limit ?? 500);
}

export interface PageTreeNode {
  id: string;
  spaceId: string;
  parentId: string | null;
  path: string;
  title: string;
  kind: PageKind;
  updatedAt: Date;
  children: PageTreeNode[];
}

/**
 * The page tree of one space.
 *
 * One flat query plus an in-memory assembly, not a recursive CTE: a space holds
 * a few hundred pages at most, and the flat read is also what the sidebar
 * needs. Pages come in the order somebody gave them, the rest after them by
 * path. Archived pages are left out.
 */
export async function getPageTree(
  workspaceId: string,
  spaceId: string,
  rootId: string | null = null,
): Promise<PageTreeNode[]> {
  const db = getDatabase();

  if (rootId !== null) {
    // Resolved through the workspace predicate, so asking for the subtree of
    // another workspace's page is a 404 rather than an empty answer.
    const root = await requirePage(workspaceId, rootId);
    if (root.spaceId !== spaceId) {
      throw new PageServiceError('not_found', 'Page not found');
    }
  }

  const rows = await db
    .select({
      id: pages.id,
      spaceId: pages.spaceId,
      parentId: pages.parentId,
      path: pages.path,
      title: pages.title,
      kind: pages.kind,
      updatedAt: pages.updatedAt,
    })
    .from(pages)
    .where(
      and(
        eq(pages.workspaceId, workspaceId),
        eq(pages.spaceId, spaceId),
        isNull(pages.deletedAt),
        isNull(pages.archivedAt),
      ),
    )
    .orderBy(sql`${pages.position} asc nulls last`, asc(pages.path));

  const byId = new Map<string, PageTreeNode>();
  for (const row of rows) {
    byId.set(row.id, { ...row, children: [] });
  }

  const roots: PageTreeNode[] = [];
  for (const row of rows) {
    const node = byId.get(row.id);
    if (!node) continue;
    const parent = row.parentId ? byId.get(row.parentId) : undefined;
    if (parent) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
  }

  if (rootId === null) return roots;

  // A subtree request answers with the requested page at its head, so the
  // caller can tell "has no children" apart from "does not exist".
  const root = byId.get(rootId);
  return root ? [root] : [];
}

export async function listRevisions(
  workspaceId: string,
  pageId: string,
  limit = 100,
): Promise<
  Array<{
    version: number;
    title: string;
    summary: string | null;
    contentHash: string;
    authorType: ActorKind;
    authorId: string;
    path: string | null;
    movedFrom: string | null;
    note: string | null;
    origin: RevisionOrigin | null;
    restoredFrom: number | null;
    linesAdded: number | null;
    linesRemoved: number | null;
    writtenAt: Date | null;
    createdAt: Date;
  }>
> {
  // The page is resolved through the workspace predicate first: revisions are
  // only reachable through a page the caller is allowed to see.
  await requirePage(workspaceId, pageId);
  const db = getDatabase();

  return db
    .select({
      version: pageRevisions.version,
      title: pageRevisions.title,
      summary: pageRevisions.summary,
      contentHash: pageRevisions.contentHash,
      authorType: pageRevisions.authorType,
      authorId: pageRevisions.authorId,
      path: pageRevisions.path,
      movedFrom: pageRevisions.movedFrom,
      note: pageRevisions.note,
      origin: pageRevisions.origin,
      restoredFrom: pageRevisions.restoredFrom,
      linesAdded: pageRevisions.linesAdded,
      linesRemoved: pageRevisions.linesRemoved,
      writtenAt: pageRevisions.writtenAt,
      createdAt: pageRevisions.createdAt,
    })
    .from(pageRevisions)
    .where(eq(pageRevisions.pageId, pageId))
    .orderBy(desc(pageRevisions.version))
    .limit(limit);
}

/** Longest description of a change. One line in a list, not a second page. */
export const MAX_REVISION_NOTE_LENGTH = 300;

/** One line of text, or null. */
export function normalizeRevisionNote(raw: string | null | undefined): string | null {
  const note = (raw ?? '').replace(/\s+/g, ' ').trim();
  return note === '' ? null : note.slice(0, MAX_REVISION_NOTE_LENGTH);
}

export interface RevisionRecord {
  pageId: string;
  version: number;
  title: string;
  body: string;
  summary: string | null;
  contentHash: string;
  authorType: ActorKind;
  authorId: string;
  path: string | null;
  movedFrom: string | null;
  note: string | null;
  createdAt: Date;
}

/**
 * One version of a page, body included, or null when the page never had it.
 *
 * Reachable only through a page the caller may see, like the listing above.
 */
export async function getRevision(
  workspaceId: string,
  pageId: string,
  version: number,
  executor: DbExecutor = getDatabase(),
): Promise<RevisionRecord | null> {
  await requirePage(workspaceId, pageId, executor);
  const [row] = await executor
    .select({
      pageId: pageRevisions.pageId,
      version: pageRevisions.version,
      title: pageRevisions.title,
      body: pageRevisions.body,
      summary: pageRevisions.summary,
      contentHash: pageRevisions.contentHash,
      authorType: pageRevisions.authorType,
      authorId: pageRevisions.authorId,
      path: pageRevisions.path,
      movedFrom: pageRevisions.movedFrom,
      note: pageRevisions.note,
      createdAt: pageRevisions.createdAt,
    })
    .from(pageRevisions)
    .where(and(eq(pageRevisions.pageId, pageId), eq(pageRevisions.version, version)))
    .limit(1);
  return row ?? null;
}

/* ------------------------------------------------------------------ */
/* Writes                                                              */
/* ------------------------------------------------------------------ */

export interface CreatePageInput {
  /**
   * The id the page is created with, when the caller needs to know it in
   * advance. Only the import pipeline uses it: a batch of pages that link to
   * each other has to resolve those links before the first body is written, and
   * it cannot do that without knowing where the pages will be. Everything else
   * leaves it out and lets PostgreSQL generate one.
   */
  id?: string;
  workspaceId: string;
  /** The space the page is created in. Parents are looked up inside it. */
  spaceId: string;
  actor: PageActor;
  title: string;
  body?: string;
  summary?: string | null;
  kind?: PageKind;
  parentId?: string | null;
  /** The parent by its path in the same space. Exclusive with `parentId`. */
  parentPath?: string;
  /** Explicit path. With a parent, only its last segment is used. */
  path?: string;
  /** Explicit last segment, joined onto the parent's path. Exclusive with `path`. */
  slug?: string;
  /**
   * A page of the other kind in the same space to pair the new page with, in
   * the transaction that creates it.
   */
  linkToPageId?: string | null;
  /** Why, in the author's words. Shown in the history. */
  note?: string | null;
  origin?: RevisionOrigin;
  /** For a text brought from elsewhere: when it was last changed there. */
  writtenAt?: Date | null;
}

/** Where a new page goes, before its segment is known to be free. */
interface CreationTarget {
  parentId: string | null;
  /**
   * The path as asked for. When `generated` is true it came from the title,
   * and the service may append `-2`, `-3`, … to its last segment.
   */
  path: string;
  parentPath: string | null;
  segment: string;
  generated: boolean;
}

/** How many numbered segments are tried before a generated path gives up. */
const MAX_GENERATED_SUFFIX = 200;
/** How many times an insert is retried after losing a race for a generated path. */
const GENERATED_PATH_ATTEMPTS = 5;

async function resolveCreationTarget(
  workspaceId: string,
  input: CreatePageInput,
): Promise<CreationTarget> {
  if (typeof input.parentId === 'string' && input.parentPath !== undefined) {
    throw new PageServiceError('validation', 'Give parent_id or parent_path, not both');
  }
  if (input.path !== undefined && input.slug !== undefined) {
    throw new PageServiceError('validation', 'Give path or slug, not both');
  }

  try {
    let parent: PageRecord | null = null;
    if (typeof input.parentId === 'string') {
      parent = await requirePage(workspaceId, input.parentId);
      if (parent.spaceId !== input.spaceId) {
        // Answered as "not found" rather than "in another space", so the refusal
        // says nothing about a space the caller may not be able to see.
        throw new PageServiceError('not_found', 'Parent page not found');
      }
    } else if (input.parentPath !== undefined) {
      parent = await getPageByPath(workspaceId, input.spaceId, input.parentPath);
      if (!parent) {
        throw new PageServiceError('not_found', 'Parent page not found', {
          parent_path: input.parentPath,
        });
      }
    }

    if (parent) refuseArchived(parent, 'parent');

    if (input.path !== undefined) {
      const normalized = normalizePath(input.path);
      if (parent) {
        // With both a parent and a path, the parent wins on placement and the
        // path contributes only its last segment. The two cannot disagree.
        const segment = lastSegment(normalized);
        return {
          path: joinPath(parent.path, segment),
          parentId: parent.id,
          parentPath: parent.path,
          segment,
          generated: false,
        };
      }
      // Without an explicit parent, the path decides: attach to whatever page
      // already occupies the path above, if any.
      const parentPath = parentPathOf(normalized);
      const implied = parentPath
        ? await getPageByPath(workspaceId, input.spaceId, parentPath)
        : null;
      if (implied) refuseArchived(implied, 'parent');
      return {
        path: normalized,
        parentId: implied?.id ?? null,
        parentPath,
        segment: lastSegment(normalized),
        generated: false,
      };
    }

    const parentPath = parent?.path ?? null;
    if (input.slug !== undefined) {
      const path = joinPath(parentPath, input.slug);
      return {
        path,
        parentId: parent?.id ?? null,
        parentPath,
        segment: lastSegment(path),
        generated: false,
      };
    }

    const segment = generateSegment(input.title);
    return {
      path: joinPath(parentPath, segment),
      parentId: parent?.id ?? null,
      parentPath,
      segment,
      generated: true,
    };
  } catch (error) {
    throw toServiceError(error);
  }
}

/**
 * The first of `segment`, `segment-2`, `segment-3`, … that no live page in the
 * space occupies under `parentPath`. Candidates are looked up a batch at a
 * time, so a title used a hundred times costs a few queries rather than a
 * hundred.
 */
async function firstFreeGeneratedPath(
  workspaceId: string,
  spaceId: string,
  parentPath: string | null,
  segment: string,
): Promise<string> {
  const db = getDatabase();
  const batch = 25;
  for (let from = 1; from <= MAX_GENERATED_SUFFIX; from += batch) {
    const candidates: string[] = [];
    for (let n = from; n < from + batch && n <= MAX_GENERATED_SUFFIX; n += 1) {
      try {
        candidates.push(joinPath(parentPath, withNumericSuffix(segment, n)));
      } catch (error) {
        throw toServiceError(error);
      }
    }
    const taken = await db
      .select({ path: pages.path })
      .from(pages)
      .where(
        and(
          eq(pages.workspaceId, workspaceId),
          eq(pages.spaceId, spaceId),
          isNull(pages.deletedAt),
          inArray(pages.path, candidates),
        ),
      );
    const occupied = new Set(taken.map((row) => row.path));
    const free = candidates.find((candidate) => !occupied.has(candidate));
    if (free !== undefined) return free;
  }
  throw new PageServiceError(
    'conflict',
    `Every numbered variant of ${segment} is taken here; choose a slug explicitly`,
    { segment },
  );
}

/** Whether this person has already made a page with this id, and with the same things in it. */
export async function createdBefore(
  id: string,
  workspaceId: string,
  userId: string,
  sent: { title: string; body: string; parentId?: string | undefined; kind: PageKind; summary?: string | undefined },
): Promise<'free' | 'same' | 'other'> {
  const [page] = await getDatabase()
    .select({ workspaceId: pages.workspaceId, by: pages.createdById, parentId: pages.parentId, kind: pages.kind, summary: pages.summary, title: pages.title, contentHash: pages.contentHash, deletedAt: pages.deletedAt })
    .from(pages)
    .where(eq(pages.id, id));
  if (!page) return 'free';
  return page.workspaceId === workspaceId &&
    page.by === userId &&
    page.deletedAt === null &&
    page.title === sent.title.trim() &&
    page.parentId === (sent.parentId ?? null) &&
    page.kind === sent.kind &&
    page.summary === (sent.summary ?? null) &&
    page.contentHash === computeContentHash(sent.body)
    ? 'same'
    : 'other';
}

/** Whose time a save takes. An import is one act over many pages, and was read under limits of its own. */
const payerOf = ({ actor, origin }: { actor: PageActor; origin?: RevisionOrigin }): string | undefined =>
  origin === 'import' ? undefined : `${actor.type}:${actor.ownerId ?? actor.id}`;

export async function createPage(input: CreatePageInput): Promise<PageRecord> {
  const title = input.title.trim();
  if (title.length === 0) {
    throw new PageServiceError('validation', 'Title must not be empty');
  }
  // Chart and diagram blocks are checked before anything is looked up, so a
  // body that cannot be stored costs no queries.
  assertValidContentBlocks(input.body ?? '', payerOf(input));

  const db = getDatabase();
  const [space] = await db
    .select({ id: spaces.id, key: spaces.key, archivedAt: spaces.archivedAt })
    .from(spaces)
    .where(and(eq(spaces.id, input.spaceId), eq(spaces.workspaceId, input.workspaceId)))
    .limit(1);
  if (!space) {
    throw new PageServiceError('not_found', 'Space not found');
  }
  if (space.archivedAt !== null) {
    throw new PageServiceError('conflict', 'This space is archived and takes no new pages', {
      space: space.key,
    });
  }

  const target = await resolveCreationTarget(input.workspaceId, { ...input, title });
  const body = input.body ?? '';
  const contentHash = computeContentHash(body);
  const linkToPageId = input.linkToPageId ?? null;

  const insert = (path: string) =>
    db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(pages)
        .values({
          ...(input.id === undefined ? {} : { id: input.id }),
          workspaceId: input.workspaceId,
          spaceId: space.id,
          parentId: target.parentId,
          path,
          title,
          kind: input.kind ?? 'technical',
          body,
          summary: input.summary ?? null,
          contentHash,
          version: 1,
          createdByType: input.actor.type,
          createdById: input.actor.id,
          updatedByType: input.actor.type,
          updatedById: input.actor.id,
        })
        .returning(pageColumns);

      if (!inserted) {
        throw new PageServiceError('conflict', 'Page could not be created');
      }

      await tx.insert(pageRevisions).values({
        pageId: inserted.id,
        version: 1,
        title: inserted.title,
        body: inserted.body,
        summary: inserted.summary,
        contentHash: inserted.contentHash,
        authorType: input.actor.type,
        authorId: input.actor.id,
        path: inserted.path,
        note: normalizeRevisionNote(input.note),
        origin: input.origin ?? null,
        writtenAt: input.writtenAt ?? null,
        linesAdded: splitLines(inserted.body).length,
        linesRemoved: 0,
      });

      await recordAudit(
        {
          workspaceId: input.workspaceId,
          actorType: input.actor.type,
          actorId: input.actor.id,
          action: 'page.created',
          target: inserted.id,
          metadata: { space: space.key, path: inserted.path, kind: inserted.kind, version: 1 },
        },
        tx,
      );

      // An imported text is somebody's archive: the names in it call nobody now.
      if (input.origin !== 'import') {
        await recordMentions(tx, {
          workspaceId: input.workspaceId,
          source: { pageId: inserted.id, version: 1, before: '' },
          author: input.actor,
          body: inserted.body,
        });
      }

      // Images the author uploaded while writing, before there was a page to
      // upload them to, become this page's — in the transaction that makes it.
      await attachUploadedImages(tx, {
        workspaceId: input.workspaceId,
        spaceId: space.id,
        pageId: inserted.id,
        actor: input.actor,
        body: inserted.body,
      });

      if (linkToPageId === null) return inserted;

      // Paired in the same transaction: a failed pairing — a counterpart of the
      // same kind, or one that is not there — leaves no half-made page behind.
      const linked = await linkPagesWithin(tx, {
        workspaceId: input.workspaceId,
        pageId: inserted.id,
        linkedPageId: linkToPageId,
        actor: input.actor,
      });
      return { ...inserted, linkedPageId: linked.linkedPageId };
    });

  if (!target.generated) {
    try {
      return await insert(target.path);
    } catch (error) {
      if (isUniqueViolation(error)) {
        const existing = await getPageByPath(input.workspaceId, space.id, target.path);
        throw new PageServiceError(
          'conflict',
          `A page already exists at ${target.path} in this space`,
          {
            path: target.path,
            space: space.key,
            ...(existing ? { existing_page_id: existing.id } : {}),
          },
        );
      }
      throw error;
    }
  }

  // A generated path is the title's, not the caller's choice, so a taken one is
  // numbered rather than refused. Two creations racing for the same number end
  // with one unique violation, and the loser simply looks again.
  for (let attempt = 1; ; attempt += 1) {
    const path = await firstFreeGeneratedPath(
      input.workspaceId,
      space.id,
      target.parentPath,
      target.segment,
    );
    try {
      return await insert(path);
    } catch (error) {
      if (!isUniqueViolation(error) || attempt >= GENERATED_PATH_ATTEMPTS) {
        if (isUniqueViolation(error)) {
          throw new PageServiceError('conflict', `A page already exists at ${path} in this space`, {
            path,
            space: space.key,
          });
        }
        throw error;
      }
    }
  }
}

export interface UpdatePageInput {
  workspaceId: string;
  pageId: string;
  actor: PageActor;
  title?: string;
  body?: string;
  summary?: string | null;
  kind?: PageKind;
  parentId?: string | null;
  path?: string;
  /**
   * The claim the caller writes under. Mandatory: a write to a page nobody
   * holds is the lost update this product exists to prevent, so there is no
   * path through this function without a lease.
   */
  claimId: string;
  /**
   * The hash the caller last read. It must still match, so a write built on
   * content someone else has since replaced is refused rather than silently
   * winning — the claim says nobody else may write, the hash says nobody did.
   */
  baseContentHash: string;
  /**
   * Who holds `claimId`, when that is not the author. A live editing session
   * holds one claim for everybody in it, under an identity of its own, and the
   * person who saves is still the author of the revision. Nothing reachable
   * from a request sets this: a handler passes the caller as `actor` and the
   * claim is checked against the caller.
   */
  claimActor?: PageActor;
  /**
   * Writes one section instead of the body. `baseContentHash` is then the hash
   * of the section, so a change elsewhere on the page does not refuse it.
   */
  section?: { id: string; text: string };
  /** Why, in the author's words. Shown in the history. */
  note?: string | null;
  origin?: RevisionOrigin;
  /** For a text brought from elsewhere: when it was last changed there. */
  writtenAt?: Date | null;
  /** The version whose content this write brings back. */
  restoredFrom?: number;
  /** People other than the author who typed what is being saved. */
  contributors?: string[];
}

/**
 * Writes a page under a claim.
 *
 * Both halves of the protocol are checked inside the transaction that holds the
 * page row locked: the lease (held by this caller, not expired, covering this
 * page) and the base hash. A failed attempt is audited too — on its own
 * connection, since the transaction that would have carried the row is the one
 * being rolled back.
 */
/** `sectionFrom` is the line the written section starts on. */
export type WrittenPage = PageRecord & { sectionFrom?: number };

export async function updatePage(input: UpdatePageInput): Promise<WrittenPage> {
  try {
    return await runUpdatePage(input);
  } catch (caught) {
    // The database is what keeps two pages off one path: of the page moved here
    // or of one below it, another page is there already.
    const error = isUniqueViolation(caught)
      ? new PageServiceError('conflict', 'Another page is already at this path', { reason: 'path_taken' })
      : caught;
    if (isPageServiceError(error)) {
      try {
        await recordAudit({
          workspaceId: input.workspaceId,
          actorType: input.actor.type,
          actorId: input.actor.id,
          action: 'page.write_rejected',
          target: input.pageId,
          metadata: {
            result: 'rejected',
            reason: error.code,
            claimId: input.claimId,
            ...(error.details ?? {}),
          },
        });
      } catch (auditError) {
        console.error('[pages] rejected write could not be audited', auditError);
      }
    }
    throw error;
  }
}

async function runUpdatePage(input: UpdatePageInput): Promise<WrittenPage> {
  const db = getDatabase();

  return db.transaction(async (tx) => {
    // The row is locked for the duration of the transaction, so two writers
    // cannot both read version N and both write version N+1.
    const [current] = await tx
      .select(pageColumns)
      .from(pages)
      .where(
        and(
          eq(pages.id, input.pageId),
          eq(pages.workspaceId, input.workspaceId),
          isNull(pages.deletedAt),
        ),
      )
      .limit(1)
      .for('update');

    if (!current) {
      throw new PageServiceError('not_found', 'Page not found');
    }

    refuseArchived(current);

    // The lease is checked before the hash, and both before anything is
    // written: a caller with no claim is told that first, rather than being
    // told its content is stale when its real problem is that it never had
    // permission to write at all.
    const claim = await requireClaimForWrite({
      tx,
      workspaceId: input.workspaceId,
      pageId: current.id,
      claimId: input.claimId,
      actor: input.claimActor ?? input.actor,
    });

    // A claim on one section is no permission to write another, unless that one is inside it.
    if (
      input.section &&
      claim.sectionId !== null &&
      claim.sectionId !== input.section.id &&
      !sectionCovers(locateSections(current.body))(claim.sectionId, input.section.id)
    ) {
      throw new PageServiceError('conflict', 'Claim covers another section', {
        reason: 'claim_section_mismatch',
        section_id: claim.sectionId,
      });
    }

    if (!input.section && input.baseContentHash !== current.contentHash) {
      throw new PageServiceError('stale_base', 'Page has changed since it was read', {
        current_content_hash: current.contentHash,
        your_base_hash: input.baseContentHash,
      });
    }

    const title = input.title === undefined ? current.title : input.title.trim();
    if (title.length === 0) {
      throw new PageServiceError('validation', 'Title must not be empty');
    }

    const replaced = input.section
      ? replaceSection(current.body, input.section.id, input.baseContentHash, input.section.text)
      : null;
    const body = replaced?.body ?? input.body ?? current.body;
    // The whole text may be written under a claim on a section, but not over a
    // section somebody else is holding meanwhile.
    if (!input.section && claim.sectionId !== null && body !== current.body) {
      await refuseOverOthersClaims(tx, claim);
    }
    // Only a body that changes is checked. A page stored before a rule existed
    // must still accept a rename or a move without first being rewritten.
    if (body !== current.body) {
      assertValidContentBlocks(body, payerOf(input));
    }
    const summary = input.summary === undefined ? current.summary : input.summary;
    const kind = input.kind ?? current.kind;
    const contentHash = computeContentHash(body);

    const { path, parentId } = await resolveMoveTarget(tx, current, input);
    const moved = path !== current.path;

    const version = current.version + 1;
    const now = new Date();
    const size = diffText(current.body, body, { context: 0, words: false }).stats;

    const [updated] = await tx
      .update(pages)
      .set({
        title,
        body,
        summary,
        kind,
        path,
        parentId,
        // Its place was among the pages it has just left.
        ...(parentId === current.parentId ? {} : { position: null }),
        contentHash,
        version,
        updatedByType: input.actor.type,
        updatedById: input.actor.id,
        updatedAt: now,
      })
      .where(eq(pages.id, current.id))
      .returning(pageColumns);

    if (!updated) {
      throw new PageServiceError('not_found', 'Page not found');
    }

    if (moved) {
      // Descendants carry the materialised path of their ancestor, so a move
      // rewrites the whole subtree — in this transaction, never as a follow-up
      // that could be interrupted half way.
      // Written as SQL rather than through the query builder: the assignment
      // targets of an UPDATE are bare column names, which the builder cannot
      // express alongside an expression that reads the same column.
      // Every placeholder is cast: the statement is sent with unspecified
      // parameter types, and PostgreSQL cannot infer them from `||` or from
      // `substring(... from ...)` on its own.
      await tx.execute(sql`
        update pages
        set path = ${path}::text || substring(path from ${current.path.length + 1}::int),
            updated_at = ${now.toISOString()}::timestamptz
        where workspace_id = ${input.workspaceId}::uuid
          and space_id = ${current.spaceId}::uuid
          and deleted_at is null
          and path like ${likePrefixPattern(current.path)}::text escape '\\'
      `);
    }

    await tx.insert(pageRevisions).values({
      pageId: updated.id,
      version,
      title: updated.title,
      body: updated.body,
      summary: updated.summary,
      contentHash: updated.contentHash,
      authorType: input.actor.type,
      authorId: input.actor.id,
      path: updated.path,
      movedFrom: moved ? current.path : null,
      note: normalizeRevisionNote(input.note),
      origin: input.origin ?? null,
      writtenAt: input.writtenAt ?? null,
      restoredFrom: input.restoredFrom ?? null,
      contributors: input.contributors && input.contributors.length > 0 ? input.contributors : null,
      linesAdded: size.added,
      linesRemoved: size.removed,
    });

    // Bringing an old text back calls nobody a second time.
    if (body !== current.body && input.origin !== 'restored' && input.origin !== 'reverted' && input.origin !== 'import') {
      await recordMentions(tx, {
        workspaceId: input.workspaceId,
        source: { pageId: updated.id, version, before: current.body },
        author: input.actor,
        body,
      });
    }

    // The holder's own write is not an intervening edit, so the lease moves to
    // the hash it just produced: a second write under the same claim would
    // otherwise be refused as stale against the first.
    await advanceClaimBaseHash(tx, claim.id, updated.contentHash);
    if (replaced) {
      const removed = input.section!.text.trim() === '';
      await followSections(tx, updated.id, renamedSections(current.body, body, replaced.from, removed), input.actor);
    }

    await recordAudit(
      {
        workspaceId: input.workspaceId,
        actorType: input.actor.type,
        actorId: input.actor.id,
        action: 'page.updated',
        target: updated.id,
        metadata: {
          version,
          path: updated.path,
          moved,
          result: 'success',
          claimId: claim.id,
          sectionId: input.section?.id ?? claim.sectionId,
          previousPath: moved ? current.path : undefined,
          previousContentHash: current.contentHash,
        },
      },
      tx,
    );

    return replaced ? { ...updated, sectionFrom: replaced.from } : updated;
  });
}

async function resolveMoveTarget(
  tx: DbExecutor,
  current: PageRecord,
  input: UpdatePageInput,
): Promise<{ path: string; parentId: string | null }> {
  if (input.parentId === undefined && input.path === undefined) {
    return { path: current.path, parentId: current.parentId };
  }

  const loadPage = async (predicate: SQL | undefined) => {
    const [row] = await tx.select(pageColumns).from(pages).where(predicate).limit(1);
    return row ?? null;
  };

  let target: { path: string; parentId: string | null };

  try {
    if (input.parentId === undefined && input.path !== undefined) {
      // A path on its own is authoritative: it places the page, and the page
      // already sitting above it becomes the parent.
      const normalized = normalizePath(input.path);
      const parentPath = parentPathOf(normalized);
      const implied = parentPath
        ? await loadPage(
            and(
              eq(pages.path, parentPath),
              eq(pages.workspaceId, current.workspaceId),
              eq(pages.spaceId, current.spaceId),
              isNull(pages.deletedAt),
            ),
          )
        : null;
      if (implied) refuseArchived(implied, 'parent');
      target = { path: normalized, parentId: implied?.id ?? null };
    } else {
      let parentPath: string | null = null;
      let parentId: string | null = null;

      if (typeof input.parentId === 'string') {
        if (input.parentId === current.id) {
          throw new PageServiceError('validation', 'A page cannot be its own parent');
        }
        const parent = await loadPage(
          and(
            eq(pages.id, input.parentId),
            eq(pages.workspaceId, current.workspaceId),
            // A page moves inside its space only.
            eq(pages.spaceId, current.spaceId),
            isNull(pages.deletedAt),
          ),
        );
        if (!parent) {
          throw new PageServiceError('not_found', 'Parent page not found');
        }
        refuseArchived(parent, 'parent');
        parentId = parent.id;
        parentPath = parent.path;
      }

      const segment =
        input.path === undefined
          ? lastSegment(current.path)
          : lastSegment(normalizePath(input.path));
      target = { path: joinPath(parentPath, segment), parentId };
    }
  } catch (error) {
    throw toServiceError(error);
  }

  if (target.parentId === current.id || isDescendantPath(target.path, current.path)) {
    throw new PageServiceError('validation', 'A page cannot be moved below itself');
  }
  return target;
}

export interface MovePageToSpaceInput {
  workspaceId: string;
  pageId: string;
  actor: PageActor;
  /** The space the page goes to. It must be another space than the page's own. */
  targetSpaceId: string;
  /** The parent in the target space. Exclusive with `parentPath`; neither means top level. */
  parentId?: string | null;
  parentPath?: string;
}

export interface MovePageToSpaceResult {
  page: PageRecord;
  fromSpaceId: string;
  previousPath: string;
  /** The page and everything below it. */
  moved: number;
  /** Pages, on either side, whose pairing was broken because the pair would have spanned two spaces. */
  unlinked: string[];
}

/** How many colliding paths or blocking claims a refusal names. */
const MOVE_DETAIL_LIMIT = 20;

/**
 * Moves a page, with everything below it, into another space.
 *
 * A move inside a space is an ordinary write and goes through `updatePage`.
 * This is the other kind: the subtree leaves one tree and joins another, and
 * for anybody who can see only one of the two spaces it is a delete or an
 * import. It therefore follows the rules of a subtree delete rather than of a
 * write. It takes no claim of its own, and someone else's live claim anywhere
 * in the subtree refuses it with `conflict`, naming the claims — a lease means
 * somebody is writing there, possibly somebody who cannot follow the page to
 * where it is going. There is no administrator override: a delete can be
 * undone by a restore, while a move under a writer would hand them a `404` in
 * the middle of their edit. The caller's own claims stay valid, since a claim
 * names a page and the page keeps its id.
 *
 * Content does not change, so no revision is written and versions and hashes
 * stay as they were: history, comments and pending reviews travel with the
 * page. What cannot travel is refused or undone, and reported:
 *
 * - a page the source space designates — its home page, its rules, the parent
 *   of its decisions — refuses the move until the space points elsewhere,
 *   because silently leaving a project without its rules is worse than a
 *   refusal that says what to do;
 * - a pairing whose other half stays behind is broken on both sides, as pairs
 *   do not span spaces, and the ids are returned;
 * - anchors stay with their pages and are from then on checked against the
 *   target space's repository.
 *
 * Soft-deleted pages below the moved page stay in the source space, as they do
 * on a move inside a space, and `restorePage` refuses them afterwards because
 * their parent is no longer there.
 *
 * Whether the caller may see both spaces is the handler's check.
 */
export async function movePageToSpace(input: MovePageToSpaceInput): Promise<MovePageToSpaceResult> {
  if (typeof input.parentId === 'string' && input.parentPath !== undefined) {
    throw new PageServiceError('validation', 'Give parent_id or parent_path, not both');
  }

  const db = getDatabase();
  let result: MovePageToSpaceResult;
  let movedPageIds: string[] = [];

  try {
    result = await db.transaction(async (tx) => {
      const [current] = await tx
        .select(pageColumns)
        .from(pages)
        .where(
          and(
            eq(pages.id, input.pageId),
            eq(pages.workspaceId, input.workspaceId),
            isNull(pages.deletedAt),
          ),
        )
        .limit(1)
        .for('update');
      if (!current) throw new PageServiceError('not_found', 'Page not found');

      if (current.spaceId === input.targetSpaceId) {
        throw new PageServiceError(
          'validation',
          'The page is already in this space; a move inside a space is a page update with parent_id or path',
        );
      }

      // Both space rows are locked, in id order so two opposite moves cannot
      // deadlock: the source so that nobody designates a page of the subtree
      // while it leaves, the target so that it is not archived under the move.
      const spaceRows = await tx
        .select({
          id: spaces.id,
          key: spaces.key,
          archivedAt: spaces.archivedAt,
          homePageId: spaces.homePageId,
          rulesPageId: spaces.rulesPageId,
          settings: spaces.settings,
        })
        .from(spaces)
        .where(
          and(
            eq(spaces.workspaceId, input.workspaceId),
            inArray(spaces.id, [current.spaceId, input.targetSpaceId]),
          ),
        )
        .orderBy(asc(spaces.id))
        .for('update');
      const source = spaceRows.find((row) => row.id === current.spaceId);
      const target = spaceRows.find((row) => row.id === input.targetSpaceId);
      if (!source) throw new PageServiceError('not_found', 'Page not found');
      if (!target) throw new PageServiceError('not_found', 'Space not found');
      if (target.archivedAt !== null) {
        throw new PageServiceError('conflict', 'This space is archived and takes no new pages', {
          space: target.key,
        });
      }

      const subtree = await tx
        .select({ id: pages.id, path: pages.path, linkedPageId: pages.linkedPageId })
        .from(pages)
        .where(
          and(
            eq(pages.workspaceId, input.workspaceId),
            eq(pages.spaceId, current.spaceId),
            isNull(pages.deletedAt),
            sql`(${pages.id} = ${current.id} or ${pages.path} like ${likePrefixPattern(current.path)} escape '\\')`,
          ),
        )
        .for('update');
      const movedIds = subtree.map((row) => row.id);
      const movedSet = new Set(movedIds);

      const decisionsPageId =
        typeof source.settings?.decisions_page_id === 'string' ? source.settings.decisions_page_id : null;
      const designated = [
        { role: 'home_page', pageId: source.homePageId },
        { role: 'rules_page', pageId: source.rulesPageId },
        { role: 'decisions_page', pageId: decisionsPageId },
      ].filter((entry): entry is { role: string; pageId: string } =>
        entry.pageId !== null && movedSet.has(entry.pageId),
      );
      if (designated.length > 0) {
        throw new PageServiceError(
          'conflict',
          'The space still uses a page being moved; choose another in the space settings first',
          {
            space: source.key,
            designated: designated.map((entry) => ({ role: entry.role, page_id: entry.pageId })),
          },
        );
      }

      const now = new Date();
      const held = await tx
        .select({
          claimId: claims.id,
          pageId: claims.pageId,
          holderType: claims.holderType,
          holderId: claims.holderId,
          holderLabel: claims.holderLabel,
          expiresAt: claims.expiresAt,
        })
        .from(claims)
        .where(
          and(
            eq(claims.workspaceId, input.workspaceId),
            inArray(claims.pageId, movedIds),
            isNull(claims.releasedAt),
            gt(claims.expiresAt, now),
          ),
        );
      const others = held.filter(
        (claim) => claim.holderType !== input.actor.type || claim.holderId !== input.actor.id,
      );
      if (others.length > 0) {
        throw new PageServiceError(
          'conflict',
          'Another actor holds a claim on this page or below it; it can be moved once they are done',
          {
            claims: others.slice(0, MOVE_DETAIL_LIMIT).map((claim) => ({
              claim_id: claim.claimId,
              page_id: claim.pageId,
              held_by: claim.holderLabel,
              actor_type: claim.holderType,
              expires_at: claim.expiresAt.toISOString(),
            })),
          },
        );
      }

      let parent: { id: string; path: string } | null = null;
      if (typeof input.parentId === 'string' || input.parentPath !== undefined) {
        let parentPath: string | undefined;
        try {
          parentPath = input.parentPath === undefined ? undefined : normalizePath(input.parentPath);
        } catch (error) {
          throw toServiceError(error);
        }
        const [row] = await tx
          .select({ id: pages.id, path: pages.path, archivedAt: pages.archivedAt })
          .from(pages)
          .where(
            and(
              eq(pages.workspaceId, input.workspaceId),
              // Looked up inside the target space only, so a parent anywhere
              // else is "not found" and says nothing about where it is.
              eq(pages.spaceId, target.id),
              isNull(pages.deletedAt),
              parentPath === undefined
                ? eq(pages.id, input.parentId as string)
                : eq(pages.path, parentPath),
            ),
          )
          .limit(1)
          .for('update');
        if (!row) throw new PageServiceError('not_found', 'Parent page not found');
        refuseArchived(row, 'parent');
        parent = row;
      }

      // Every path of the subtree is rebuilt and validated, not only the
      // root's: a deep subtree put under a deep parent can pass the depth or
      // length limit somewhere below the page that was asked about.
      const newRootPath = joinPath(parent?.path ?? null, lastSegment(current.path));
      try {
        for (const row of subtree) {
          normalizePath(newRootPath + row.path.slice(current.path.length));
        }
      } catch (error) {
        throw toServiceError(error);
      }

      // A path on its own can place a page with no page above it, so the target
      // can hold pages below the new root even when the root itself is free.
      const occupied = await tx
        .select({ path: pages.path })
        .from(pages)
        .where(
          and(
            eq(pages.workspaceId, input.workspaceId),
            eq(pages.spaceId, target.id),
            isNull(pages.deletedAt),
            sql`(${pages.path} = ${newRootPath} or ${pages.path} like ${likePrefixPattern(newRootPath)} escape '\\')`,
          ),
        )
        .orderBy(asc(pages.path))
        .limit(MOVE_DETAIL_LIMIT);
      if (occupied.length > 0) {
        throw new PageServiceError(
          'conflict',
          'The target space already has a page at a path this move would use',
          { space: target.key, paths: occupied.map((row) => row.path) },
        );
      }

      // One statement for the whole subtree, as for a move inside a space, and
      // for the same reason it is written as SQL with every placeholder cast.
      await tx.execute(sql`
        update pages
        set space_id = ${target.id}::uuid,
            path = ${newRootPath}::text || substring(path from ${current.path.length + 1}::int),
            updated_at = ${now.toISOString()}::timestamptz
        where workspace_id = ${input.workspaceId}::uuid
          and space_id = ${current.spaceId}::uuid
          and deleted_at is null
          and (id = ${current.id}::uuid or path like ${likePrefixPattern(current.path)}::text escape '\\')
      `);

      const [updated] = await tx
        .update(pages)
        .set({ parentId: parent?.id ?? null, position: null })
        .where(eq(pages.id, current.id))
        .returning(pageColumns);
      if (!updated) throw new PageServiceError('not_found', 'Page not found');

      // Pairs do not span spaces. A pair that moves whole stays; one that would
      // be split is broken on both sides in this transaction.
      const split = subtree.filter(
        (row) => row.linkedPageId !== null && !movedSet.has(row.linkedPageId),
      );
      const unlinked = split.flatMap((row) => [row.id, row.linkedPageId as string]);
      if (unlinked.length > 0) {
        await tx
          .update(pages)
          .set({ linkedPageId: null, updatedAt: now })
          .where(and(eq(pages.workspaceId, input.workspaceId), inArray(pages.id, unlinked)));
      }

      // Comments and reviews carry the space of their page, and visibility is
      // decided on that column: left behind, it would keep a thread readable
      // from the space the page has just left.
      await tx
        .update(pageComments)
        .set({ spaceId: target.id })
        .where(
          and(eq(pageComments.workspaceId, input.workspaceId), inArray(pageComments.pageId, movedIds)),
        );
      await tx
        .update(pageReviews)
        .set({ spaceId: target.id })
        .where(
          and(eq(pageReviews.workspaceId, input.workspaceId), inArray(pageReviews.pageId, movedIds)),
        );

      await recordAudit(
        {
          workspaceId: input.workspaceId,
          actorType: input.actor.type,
          actorId: input.actor.id,
          action: 'page.moved_to_space',
          target: current.id,
          metadata: {
            result: 'success',
            fromSpaceId: current.spaceId,
            fromSpace: source.key,
            toSpaceId: target.id,
            toSpace: target.key,
            previousPath: current.path,
            path: updated.path,
            parentId: updated.parentId,
            descendants: movedIds.length - 1,
            unlinked,
          },
        },
        tx,
      );

      movedPageIds = movedIds;
      return {
        page: linkedAfterMove(updated, unlinked),
        fromSpaceId: current.spaceId,
        previousPath: current.path,
        moved: movedIds.length,
        unlinked,
      };
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new PageServiceError(
        'conflict',
        'The target space already has a page at a path this move would use',
      );
    }
    if (isPageServiceError(error) && error.code === 'conflict') {
      try {
        await recordAudit({
          workspaceId: input.workspaceId,
          actorType: input.actor.type,
          actorId: input.actor.id,
          action: 'page.move_rejected',
          target: input.pageId,
          metadata: {
            result: 'rejected',
            reason: error.code,
            toSpaceId: input.targetSpaceId,
            ...(error.details ?? {}),
          },
        });
      } catch (auditError) {
        console.error('[pages] move refusal could not be audited', auditError);
      }
    }
    throw error;
  }

  // A live editing session remembers the space it was opened in and whom it
  // authorised there. None can be live here — a session holds a claim, and a
  // claim refuses the move — but a paused one can, so they are ended and every
  // browser is authorised again against the space the page is in now.
  // Imported on demand: the session module sits above this one.
  try {
    const { closeRoomsForPages } = await import('../collab/rooms');
    await closeRoomsForPages(movedPageIds);
  } catch (error) {
    console.error('[pages] live sessions could not be ended after a move', error);
  }

  return result;
}

/** The record as it stands after the pairing of the moved page itself was broken, if it was. */
function linkedAfterMove(page: PageRecord, unlinked: readonly string[]): PageRecord {
  return unlinked.includes(page.id) ? { ...page, linkedPageId: null } : page;
}

export interface DeletePageInput {
  workspaceId: string;
  pageId: string;
  actor: PageActor;
  /**
   * True only for a human workspace administrator. It is what lets a delete go
   * ahead over other actors' live claims in the subtree, releasing them.
   */
  overrideClaims?: boolean;
}

/**
 * Soft-deletes a page and everything below it.
 *
 * The rows stay so their revision history survives; only `deleted_at` is set,
 * which is also what frees the path for reuse, because the uniqueness index
 * covers live rows only. The paired counterpart is unlinked in the same
 * transaction so the pair never points at a deleted page from one side.
 *
 * Someone else's live claim anywhere in the subtree refuses the delete with
 * `conflict`, naming the claims: a lease means somebody is in the middle of
 * writing there, and removing the page under them is the lost update claims
 * exist to prevent. The caller's own claims do not count. A human
 * administrator may override, which releases those claims as `forced`. A
 * refusal is audited as `page.delete_rejected`.
 */
export async function deletePage(
  input: DeletePageInput,
  /** To make the delete part of a larger transaction. */
  executor?: DbExecutor,
): Promise<{ deleted: number }> {
  const db = executor ?? getDatabase();

  try {
    return await db.transaction(async (tx) => {
      const [current] = await tx
        .select(pageColumns)
        .from(pages)
        .where(
          and(
            eq(pages.id, input.pageId),
            eq(pages.workspaceId, input.workspaceId),
            isNull(pages.deletedAt),
          ),
        )
        .limit(1)
        .for('update');

      if (!current) {
        throw new PageServiceError('not_found', 'Page not found');
      }

      const now = new Date();
      // The same path exists once per space, so the subtree is the prefix match
      // inside the page's own space and nowhere else.
      const subtree = sql`(${pages.spaceId} = ${current.spaceId} and (${pages.id} = ${current.id} or ${pages.path} like ${likePrefixPattern(current.path)} escape '\\'))`;

      if (!input.overrideClaims) {
        const held = await tx
          .select({
            claimId: claims.id,
            pageId: claims.pageId,
            holderType: claims.holderType,
            holderId: claims.holderId,
            holderLabel: claims.holderLabel,
            expiresAt: claims.expiresAt,
          })
          .from(claims)
          .innerJoin(pages, eq(pages.id, claims.pageId))
          .where(
            and(
              eq(claims.workspaceId, input.workspaceId),
              eq(pages.workspaceId, input.workspaceId),
              isNull(pages.deletedAt),
              isNull(claims.releasedAt),
              gt(claims.expiresAt, now),
              subtree,
            ),
          );

        const others = held.filter(
          (claim) => claim.holderType !== input.actor.type || claim.holderId !== input.actor.id,
        );
        if (others.length > 0) {
          throw new PageServiceError(
            'conflict',
            'Another actor holds a claim on this page or below it; only an administrator can delete it now',
            {
              claims: others.map((claim) => ({
                claim_id: claim.claimId,
                page_id: claim.pageId,
                held_by: claim.holderLabel,
                actor_type: claim.holderType,
                expires_at: claim.expiresAt.toISOString(),
              })),
            },
          );
        }
      }

      const removed = await tx
        .update(pages)
        .set({
          deletedAt: now,
          deletedByType: input.actor.type,
          deletedById: input.actor.id,
          linkedPageId: null,
          updatedAt: now,
        })
        .where(and(eq(pages.workspaceId, input.workspaceId), isNull(pages.deletedAt), subtree))
        .returning({ id: pages.id });

      const removedIds = removed.map((row) => row.id);
      if (removedIds.length > 0) {
        await tx
          .update(pages)
          .set({ linkedPageId: null, updatedAt: now })
          .where(
            and(
              eq(pages.workspaceId, input.workspaceId),
              inArray(pages.linkedPageId, removedIds),
            ),
          );
      }

      // A claim on a page that no longer exists would sit in the presence board
      // until its TTL ran out, naming a page nobody can open.
      const releasedClaims = await releaseClaimsForPages(
        tx,
        input.workspaceId,
        removedIds,
        input.actor,
        now,
      );

      await recordAudit(
        {
          workspaceId: input.workspaceId,
          actorType: input.actor.type,
          actorId: input.actor.id,
          action: 'page.deleted',
          target: current.id,
          metadata: {
            path: current.path,
            descendants: removedIds.length - 1,
            claimsReleased: releasedClaims,
            // The deletion timestamp is what a restore matches the subtree on.
            deletedAt: now.toISOString(),
          },
        },
        tx,
      );

      return { deleted: removedIds.length };
    });
  } catch (error) {
    if (isPageServiceError(error) && error.code === 'conflict') {
      try {
        await recordAudit({
          workspaceId: input.workspaceId,
          actorType: input.actor.type,
          actorId: input.actor.id,
          action: 'page.delete_rejected',
          target: input.pageId,
          metadata: { result: 'rejected', reason: error.code, ...(error.details ?? {}) },
        });
      } catch (auditError) {
        console.error('[pages] delete refusal could not be audited', auditError);
      }
    }
    throw error;
  }
}

export interface RestorePageInput {
  workspaceId: string;
  pageId: string;
  actor: PageActor;
  /**
   * When the old place cannot be had — the path is taken, the parent is gone or
   * elsewhere — put the page at the top of its space, under a free path.
   */
  relocate?: boolean;
}

/**
 * Brings a soft-deleted page back, with the subtree that was deleted with it.
 *
 * "With it" is exact: the rows restored are the page and the rows below its
 * path that carry the same `deleted_at`, i.e. that went in the same delete. A
 * child deleted separately earlier stays deleted.
 *
 * It is refused with `conflict` rather than guessed at when the tree has moved
 * on: a live page now occupies one of the paths, the parent is itself deleted,
 * or the parent has since moved so the old path no longer sits under it. Links
 * to a counterpart were cleared by the delete and are not re-created; pairing
 * again is an explicit act.
 */
export async function restorePage(input: RestorePageInput): Promise<{ restored: number; path: string }> {
  const db = getDatabase();

  try {
    return await db.transaction(async (tx) => {
      const [current] = await tx
        .select(pageColumns)
        .from(pages)
        .where(and(eq(pages.id, input.pageId), eq(pages.workspaceId, input.workspaceId)))
        .limit(1)
        .for('update');

      if (!current) throw new PageServiceError('not_found', 'Page not found');
      if (current.deletedAt === null) {
        throw new PageServiceError('conflict', 'Page is not deleted');
      }

      const placeProblem = async (): Promise<PageServiceError | null> => {
        if (current.parentId === null) return null;
        const [parent] = await tx
          .select({
            id: pages.id,
            path: pages.path,
            spaceId: pages.spaceId,
            deletedAt: pages.deletedAt,
            archivedAt: pages.archivedAt,
          })
          .from(pages)
          .where(and(eq(pages.id, current.parentId), eq(pages.workspaceId, input.workspaceId)))
          .limit(1)
          .for('update');
        if (!parent || parent.deletedAt !== null) {
          return new PageServiceError('conflict', 'The parent page is deleted; restore it first', {
            reason: 'parent_deleted',
            parent_id: current.parentId,
          });
        }
        // A parent that went to another space can carry the very path it had
        // here, so the path comparison alone would restore this page under a
        // page of another tree.
        if (parent.spaceId !== current.spaceId) {
          return new PageServiceError(
            'conflict',
            'The parent page has moved to another space since this page was deleted',
            { reason: 'parent_moved', parent_id: parent.id, path: current.path },
          );
        }
        if (parentPathOf(current.path) !== parent.path) {
          return new PageServiceError('conflict', 'The parent page has moved since this page was deleted', {
            reason: 'parent_moved',
            parent_id: parent.id,
            parent_path: parent.path,
            path: current.path,
          });
        }
        if (parent.archivedAt !== null && current.archivedAt === null) {
          return new PageServiceError('conflict', 'The parent page has been archived since this page was deleted', {
            reason: 'parent_archived',
            parent_id: parent.id,
          });
        }
        return null;
      };
      let problem = await placeProblem();
      if (problem && !input.relocate) throw problem;

      const subtree = await tx
        .select({ id: pages.id, path: pages.path })
        .from(pages)
        .where(
          and(
            eq(pages.workspaceId, input.workspaceId),
            eq(pages.spaceId, current.spaceId),
            eq(pages.deletedAt, current.deletedAt),
            sql`(${pages.id} = ${current.id} or ${pages.path} like ${likePrefixPattern(current.path)} escape '\\')`,
          ),
        );

      const paths = subtree.map((row) => row.path);
      const occupied = await tx
        .select({ path: pages.path })
        .from(pages)
        .where(
          and(
            eq(pages.workspaceId, input.workspaceId),
            eq(pages.spaceId, current.spaceId),
            isNull(pages.deletedAt),
            inArray(pages.path, paths),
          ),
        );
      if (occupied.length > 0) {
        problem ??= new PageServiceError('conflict', 'A live page already exists at a path being restored', {
          reason: 'path_taken',
          paths: occupied.map((row) => row.path),
        });
      }
      if (problem && !input.relocate) throw problem;

      // Under the first free name at the top of the space, with everything below.
      let path = current.path;
      if (problem) {
        const segment = lastSegment(current.path);
        for (let n = 1; ; n += 1) {
          path = joinPath(null, n === 1 ? segment : `${segment}-${n}`);
          const [taken] = await tx
            .select({ id: pages.id })
            .from(pages)
            .where(
              and(
                eq(pages.workspaceId, input.workspaceId),
                eq(pages.spaceId, current.spaceId),
                isNull(pages.deletedAt),
                sql`(${pages.path} = ${path} or ${pages.path} like ${likePrefixPattern(path)} escape '\\')`,
              ),
            )
            .limit(1);
          if (!taken) break;
        }
        await tx.execute(sql`
          update pages
          set path = ${path}::text || substring(path from ${current.path.length + 1}::int)
          where workspace_id = ${input.workspaceId}::uuid
            and id in (${sql.join(subtree.map((row) => sql`${row.id}::uuid`), sql`, `)})
        `);
        await tx.update(pages).set({ parentId: null, position: null }).where(eq(pages.id, current.id));
      }

      const now = new Date();
      const restored = await tx
        .update(pages)
        .set({ deletedAt: null, deletedByType: null, deletedById: null, updatedAt: now })
        .where(
          and(
            eq(pages.workspaceId, input.workspaceId),
            isNotNull(pages.deletedAt),
            inArray(
              pages.id,
              subtree.map((row) => row.id),
            ),
          ),
        )
        .returning({ id: pages.id });

      await recordAudit(
        {
          workspaceId: input.workspaceId,
          actorType: input.actor.type,
          actorId: input.actor.id,
          action: 'page.restored',
          target: current.id,
          metadata: { path, previousPath: path === current.path ? undefined : current.path, descendants: restored.length - 1 },
        },
        tx,
      );

      return { restored: restored.length, path };
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new PageServiceError('conflict', 'A live page already exists at a path being restored');
    }
    throw error;
  }
}

export interface LinkPagesInput {
  workspaceId: string;
  pageId: string;
  /** `null` breaks the pair from either side. */
  linkedPageId: string | null;
  actor: PageActor;
}

/**
 * Pairs a technical page with its human counterpart, or unpairs them.
 *
 * Both rows are written together: a pair that only one side knows about is the
 * bug this function exists to make impossible. Relinking a page that was
 * already paired also clears the abandoned partner.
 */
export async function linkPages(
  input: LinkPagesInput,
): Promise<{ pageId: string; linkedPageId: string | null }> {
  return getDatabase().transaction((tx) => linkPagesWithin(tx, input));
}

/** `linkPages` inside a transaction the caller already holds. */
async function linkPagesWithin(
  tx: Transaction,
  input: LinkPagesInput,
): Promise<{ pageId: string; linkedPageId: string | null }> {
  const [page] = await tx
    .select(pageColumns)
    .from(pages)
    .where(
      and(
        eq(pages.id, input.pageId),
        eq(pages.workspaceId, input.workspaceId),
        isNull(pages.deletedAt),
      ),
    )
    .limit(1)
    .for('update');

  if (!page) {
    throw new PageServiceError('not_found', 'Page not found');
  }

  const now = new Date();

  const clearPartner = async (partnerId: string | null) => {
    if (!partnerId || partnerId === input.linkedPageId) return;
    await tx
      .update(pages)
      .set({ linkedPageId: null, updatedAt: now })
      .where(and(eq(pages.id, partnerId), eq(pages.workspaceId, input.workspaceId)));
  };

  if (input.linkedPageId === null) {
    await clearPartner(page.linkedPageId);
    await tx
      .update(pages)
      .set({ linkedPageId: null, updatedAt: now })
      .where(eq(pages.id, page.id));

    await recordAudit(
      {
        workspaceId: input.workspaceId,
        actorType: input.actor.type,
        actorId: input.actor.id,
        action: 'page.unlinked',
        target: page.id,
        metadata: { previousLinkedPageId: page.linkedPageId },
      },
      tx,
    );
    return { pageId: page.id, linkedPageId: null };
  }

  if (input.linkedPageId === page.id) {
    throw new PageServiceError('validation', 'A page cannot be linked to itself');
  }

  const [counterpart] = await tx
    .select(pageColumns)
    .from(pages)
    .where(
      and(
        eq(pages.id, input.linkedPageId),
        eq(pages.workspaceId, input.workspaceId),
        // A pair lives in one space: the technical and the human page of
        // one subject belong to the same project.
        eq(pages.spaceId, page.spaceId),
        isNull(pages.deletedAt),
      ),
    )
    .limit(1)
    .for('update');

  if (!counterpart) {
    throw new PageServiceError('not_found', 'Page not found');
  }
  if (counterpart.kind === page.kind) {
    throw new PageServiceError(
      'validation',
      'A pair must join one technical page with one human page',
      { kind: page.kind },
    );
  }

  await clearPartner(page.linkedPageId);
  await clearPartner(counterpart.linkedPageId);

  await tx
    .update(pages)
    .set({ linkedPageId: counterpart.id, updatedAt: now })
    .where(eq(pages.id, page.id));
  await tx
    .update(pages)
    .set({ linkedPageId: page.id, updatedAt: now })
    .where(eq(pages.id, counterpart.id));

  await recordAudit(
    {
      workspaceId: input.workspaceId,
      actorType: input.actor.type,
      actorId: input.actor.id,
      action: 'page.linked',
      target: page.id,
      metadata: { linkedPageId: counterpart.id },
    },
    tx,
  );

  return { pageId: page.id, linkedPageId: counterpart.id };
}

/* ------------------------------------------------------------------ */
/* Search                                                              */
/* ------------------------------------------------------------------ */

export interface SearchOptions {
  query: string;
  /**
   * The spaces to search. Always explicit: the handler decides what "all
   * spaces" means for its caller — every visible, unarchived space — and an
   * empty list finds nothing.
   */
  spaceIds: readonly string[];
  limit?: number;
  kind?: PageKind;
  /** Archived pages too; they are left out otherwise. */
  includeArchived?: boolean;
}

export interface SearchHit {
  pageId: string;
  spaceId: string;
  spaceKey: string;
  spaceName: string;
  path: string;
  title: string;
  kind: PageKind;
  snippet: string;
  /** The title and the snippet again, cut where the words that were searched for begin and end. */
  marked: { title: MarkedText; snippet: MarkedText };
  contentHash: string;
  updatedAt: Date;
  updatedBy: { type: ActorKind; id: string };
  /** True when no page has every word and this one has some of them, or a word like them. */
  partial: boolean;
}

export type MarkedText = Array<{ text: string; hit: boolean }>;

// From Unicode's private use area: characters no page has a reason to contain.
const HIT_START = '\uE000';
const HIT_END = '\uE001';
const HIT_MARKS = `StartSel=${HIT_START},StopSel=${HIT_END}`;
const HEADLINE_OPTIONS = `${HIT_MARKS},MaxWords=32,MinWords=12,MaxFragments=2,FragmentDelimiter=" … "`;
/** A Markdown link or image: a snippet shows its words and not the address. */
const LINK_WITH_TARGET = '!?\\[([^]\\n]*)\\]\\([^)\\s]*(?:\\s+"[^"]*")?\\)';
const TITLE_OPTIONS = `${HIT_MARKS},HighlightAll=true`;

/** Turns the marks into pieces of plain text, so that nothing found is ever put on a screen as markup. */
export function readMarks(value: string): MarkedText {
  const pieces: MarkedText = [];
  let hit = false;
  for (const piece of value.trim().split(/([\uE000\uE001])/)) {
    if (piece === HIT_START) hit = true;
    else if (piece === HIT_END) hit = false;
    else if (piece !== '') pieces.push({ text: piece, hit });
  }
  return pieces;
}

/** The text with every occurrence of the terms marked, whatever its case. */
export function markTerms(text: string, terms: readonly string[]): MarkedText {
  if (text === '' || terms.length === 0) return text === '' ? [] : [{ text, hit: false }];
  const words = [...terms].sort((a, b) => b.length - a.length).map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return text
    .split(new RegExp(`(${words.join('|')})`, 'iu'))
    .map((piece, index) => ({ text: piece, hit: index % 2 === 1 }))
    .filter((piece) => piece.text !== '');
}

/** Characters of the text shown before and after what was found in it. */
const BEFORE_HIT = 30;
const SNIPPET_LENGTH = 140;
/** A term is looked for in the whole text, so their number is the price of the search. */
const MAX_LOOSE_TERMS = 8;

interface SearchRow extends Record<string, unknown> {
  id: string;
  space_id: string;
  space_key: string;
  space_name: string;
  path: string;
  title: string;
  kind: PageKind;
  content_hash: string;
  updated_at: string | Date;
  updated_by_type: ActorKind;
  updated_by_id: string;
  snippet: string;
  marked_title: string;
}

function hitOf(row: SearchRow, title: MarkedText, snippet: MarkedText, partial: boolean): SearchHit {
  return {
    pageId: row.id,
    spaceId: row.space_id,
    spaceKey: row.space_key,
    spaceName: row.space_name,
    path: row.path,
    title: row.title,
    kind: row.kind,
    snippet: snippet.map((piece) => piece.text).join(''),
    marked: { title, snippet },
    contentHash: row.content_hash,
    updatedAt: row.updated_at instanceof Date ? row.updated_at : new Date(row.updated_at),
    updatedBy: { type: row.updated_by_type, id: row.updated_by_id },
    partial,
  };
}

/**
 * Builds a prefix query from the caller's words: `auth to` becomes
 * `auth:* & to:*`. It is the fallback for a partial word, which
 * `plainto_tsquery` cannot match because it compares whole lexemes.
 */
function toPrefixQuery(terms: readonly string[]): string {
  // One letter begins half the words there are: it is looked for as it stands.
  return terms.map((term) => (/^[a-zа-я0-9]$/.test(term) ? term : `${term}:*`)).join(' & ');
}

/** Words of the visible titles a mistyped word is compared with, at most. */
const TITLES_COMPARED = 5_000;

/**
 * Full-text search over title, summary and body, ranked, scoped to one
 * workspace and to the spaces the caller names. Nothing here reaches outside
 * PostgreSQL: at one-workspace scale a separate search service would be a
 * dependency bought for nothing.
 */
export async function searchPages(
  workspaceId: string,
  options: SearchOptions,
): Promise<SearchHit[]> {
  // Stored the same way, see `pages.search_vector`.
  const query = options.query.trim().replaceAll('ё', 'е').replaceAll('Ё', 'Е');
  if (query.length === 0 || options.spaceIds.length === 0) return [];
  const spaceFilter = sql.join(
    options.spaceIds.map((id) => sql`${id}::uuid`),
    sql`, `,
  );

  const limit = Math.min(Math.max(options.limit ?? 10, 1), 50);
  const db = getDatabase();

  const run = async (tsquery: SQL, partial = false, matched?: SQL): Promise<SearchHit[]> => {
    const kindFilter = options.kind ? sql`and p.kind = ${options.kind}::page_kind` : sql``;
    const result = await db.execute<SearchRow>(sql`
      select p.id,
             p.space_id,
             s.key as space_key,
             s.name as space_name,
             p.path,
             p.title,
             p.kind,
             p.content_hash,
             p.updated_at,
             p.updated_by_type,
             p.updated_by_id,
             ts_headline(
               'russian',
               coalesce(p.summary, '') || ' ' || regexp_replace(p.body, ${LINK_WITH_TARGET}, ${'\\1'}, 'g'),
               q.query,
               ${HEADLINE_OPTIONS}
             ) as snippet,
             ts_headline('russian', p.title, q.query, ${TITLE_OPTIONS}) as marked_title
      from pages p
      join spaces s on s.id = p.space_id and s.workspace_id = p.workspace_id,
      ${tsquery} as q(query)
      where p.workspace_id = ${workspaceId}
        and p.space_id in (${spaceFilter})
        and p.deleted_at is null
        ${options.includeArchived ? sql`` : sql`and p.archived_at is null`}
        and p.search_vector @@ q.query
        ${kindFilter}
      order by ${matched ? sql`${matched} desc, ` : sql``}ts_rank_cd(p.search_vector, q.query) desc, p.updated_at desc
      limit ${limit}
    `);

    const rows = Array.isArray(result) ? (result as SearchRow[]) : [];
    return rows.map((row) => {
      return hitOf(row, readMarks(row.marked_title), readMarks(row.snippet ?? ''), partial);
    });
  };

  // Japanese and Chinese have no spaces, so the index holds whole phrases: a
  // word in the middle of one is found by reading the text itself.
  const written = searchTerms(query, MAX_LOOSE_TERMS);
  const loose = async (terms: readonly string[], partial: boolean, afterUnspaced = false): Promise<SearchHit[]> => {
    if (terms.length === 0) return [];
    const has = (field: SQL, term: string): SQL =>
      // The terms are letters and digits only, see `searchTerms`.
      afterUnspaced ? sql`${field} ~* ${`[ぁ-ヿ一-鿿]${term}`}` : sql`strpos(lower(${field}), ${term}) > 0`;
    const count = (field: SQL): SQL => sql`(${sql.join(terms.map((term) => sql`(${has(field, term)})::int`), sql` + `)})`;
    const each = sql.join(
      terms.map((term) => has(sql`(p.title || ' ' || coalesce(p.summary, '') || ' ' || p.body)`, term)),
      partial ? sql` or ` : sql` and `,
    );
    const text = sql`(p.title || ' ' || coalesce(p.summary, '') || ' ' || p.body)`;
    const result = await db.execute<SearchRow>(sql`
      select f.*, substr(f.plain, greatest(f.at - ${BEFORE_HIT}, 1), ${SNIPPET_LENGTH}) as snippet, f.at > ${BEFORE_HIT + 1} as cut
      from (
        select p.id, p.space_id, s.key as space_key, s.name as space_name, p.path, p.title, p.kind,
               p.content_hash, p.updated_at, p.updated_by_type, p.updated_by_id,
               p.title as marked_title, t.plain,
               coalesce((select min(nullif(strpos(lower(t.plain), term), 0)) from unnest(array[${sql.join(terms.map((term) => sql`${term}::text`), sql`, `)}]) as term), 1) as at
        from pages p
        join spaces s on s.id = p.space_id and s.workspace_id = p.workspace_id,
        lateral (select coalesce(p.summary || ' ', '') || regexp_replace(p.body, ${LINK_WITH_TARGET}, ${'\\1'}, 'g') as plain) as t
        where p.workspace_id = ${workspaceId}
          and p.space_id in (${spaceFilter})
          and p.deleted_at is null
          ${options.includeArchived ? sql`` : sql`and p.archived_at is null`}
          ${options.kind ? sql`and p.kind = ${options.kind}::page_kind` : sql``}
          and (${each})
        order by ${partial ? sql`${count(text)} desc, ` : sql``}${count(sql`p.title`)} desc, p.updated_at desc
        limit ${limit}
      ) as f
    `);
    return (Array.isArray(result) ? (result as unknown as (SearchRow & { cut: boolean })[]) : []).map((row) => {
      const snippet = markTerms(`${row.cut ? '… ' : ''}${row.snippet.replace(/\s+/g, ' ').trim()}`, terms);
      return hitOf(row, markTerms(row.title, terms), snippet, partial);
    });
  };
  if (isUnspaced(query)) {
    const whole = await loose(written, false);
    if (whole.length > 0) return whole;
    return loose(written.flatMap((term) => (isUnspaced(term) ? unspacedWords(term) : [term])).slice(0, MAX_LOOSE_TERMS), true);
  }

  const direct = await run(sql`plainto_tsquery('russian', ${query})`);
  if (direct.length > 0) return direct;

  // Nothing matched whole words. Retry treating the last characters of each
  // word as a prefix, which is what makes a half-typed query find a page.
  const terms = searchTerms(query);
  if (terms.length === 0) return [];
  const beginnings = await run(sql`to_tsquery('russian', ${toPrefixQuery(terms)})`);
  if (beginnings.length > 0) return beginnings;

  // `環境はDockerで`: a Latin word inside such a phrase.
  const inside = await loose(written, false, true);
  if (inside.length > 0) return inside;

  // Still nothing: pages with some of the words, those with the most first. A
  // word is also tried as typed on the other keyboard layout and as the title
  // words one or two letters away from it.
  const titles = await db
    .select({ title: pages.title })
    .from(pages)
    .where(
      and(
        eq(pages.workspaceId, workspaceId),
        inArray(pages.spaceId, options.spaceIds),
        isNull(pages.deletedAt),
        ...(options.includeArchived ? [] : [isNull(pages.archivedAt)]),
      ),
    )
    .orderBy(desc(pages.updatedAt))
    .limit(TITLES_COMPARED);
  const known = new Set(titles.flatMap((row) => searchTerms(row.title, Infinity)));
  const telling = terms.filter((term) => term.length > 2);
  if (telling.length === 0) return [];
  const wanted = telling.map((term) => sql`to_tsquery('russian', ${alternativesOf(term, known).map((word) => `${word}:*`).join(' | ')})`);
  const any = sql`(select ${sql.join(wanted, sql` || `)})`;
  const matched = sql`(${sql.join(
    wanted.map((word) => sql`(p.search_vector @@ ${word})::int`),
    sql` + `,
  )})`;
  return run(any, true, matched);
}
