import 'server-only';

import { and, isNull, asc, eq, ne, sql } from 'drizzle-orm';
import { anchors, pages, spaces } from '@clewwiki/db';
import type { ActorKind, AnchorStateValue, SpaceSettings } from '@clewwiki/db';
import {
  buildFileIndex,
  extractDeclarations,
  languageForPath,
  lineRangeAnchor,
  resolveAnchor,
  SOURCE_EXTENSIONS,
} from '@clewwiki/anchors';
import type {
  AnchorDetail,
  AnchorTarget,
  Declaration,
  FileIndex,
  IndexedFile,
} from '@clewwiki/anchors';

import { recordAudit } from '../audit';
import { getDatabase } from '../db';
import { PageServiceError } from '../pages/errors';
import {
  listTree,
  MAX_SOURCE_BYTES,
  readBlob,
  requireRepositorySettings,
  resolveCommit,
  syncRepository,
  withRepositoryLock,
} from '../repository';
import { isSafeRepoPath } from '../repository/settings';

/**
 * The anchor service.
 *
 * An anchor is created against a declaration that exists *now*: the server
 * resolves it at creation time and stores the hashes it found, so the first
 * check has something to compare against and a typo in a symbol name is
 * refused at the point it is made rather than reported as `lost` a week later.
 *
 * A check recomputes state and writes it back. It never edits a page and never
 * re-points an anchor on its own — `docs/architecture.md` is explicit that a
 * human or an agent reviews and clears the flag, because a mechanism that
 * quietly fixes itself is a mechanism nobody can trust the silence of.
 *
 * Every function takes the caller's `workspaceId` and puts it in the SQL
 * predicate, so an anchor belonging to another workspace is invisible rather
 * than merely forbidden.
 *
 * The repository an anchor is checked against is the one linked to the space
 * of the anchor's page. It is read here, from the page, rather than handed in
 * by the caller, so an anchor can never be checked against another project's
 * code by passing the wrong settings.
 */

export interface AnchorActor {
  type: ActorKind;
  id: string;
}

export interface AnchorRecord {
  id: string;
  workspaceId: string;
  pageId: string;
  sectionId: string | null;
  language: string;
  kind: string;
  qualifiedName: string;
  container: string | null;
  fileHint: string;
  tokenHash: string;
  bodyHash: string | null;
  bodyTokenCount: number;
  lineStart: number | null;
  lineEnd: number | null;
  fallback: boolean;
  state: AnchorStateValue;
  detail: Record<string, unknown> | null;
  lastCheckedRef: string | null;
  lastCheckedAt: Date | null;
  createdByType: ActorKind;
  createdById: string;
  createdAt: Date;
  updatedAt: Date;
}

const anchorColumns = {
  id: anchors.id,
  workspaceId: anchors.workspaceId,
  pageId: anchors.pageId,
  sectionId: anchors.sectionId,
  language: anchors.language,
  kind: anchors.kind,
  qualifiedName: anchors.qualifiedName,
  container: anchors.container,
  fileHint: anchors.fileHint,
  tokenHash: anchors.tokenHash,
  bodyHash: anchors.bodyHash,
  bodyTokenCount: anchors.bodyTokenCount,
  lineStart: anchors.lineStart,
  lineEnd: anchors.lineEnd,
  fallback: anchors.fallback,
  state: anchors.state,
  detail: anchors.detail,
  lastCheckedRef: anchors.lastCheckedRef,
  lastCheckedAt: anchors.lastCheckedAt,
  createdByType: anchors.createdByType,
  createdById: anchors.createdById,
  createdAt: anchors.createdAt,
  updatedAt: anchors.updatedAt,
} as const;

/**
 * What one check may spend reading the repository.
 *
 * The move and rename stages of the ladder need a repository-wide view, and
 * "read everything" is not a plan for a monorepo — or for a repository with
 * generated or vendored sources, or one built to be expensive. So every check
 * carries a budget: how many files it may read, how many bytes of source it may
 * hold, and how long it may spend reading and parsing. When any of the three
 * runs out, the check stops reading and says so in its result (`complete:
 * false`, with the limit that was hit) rather than truncating silently. An
 * anchor the partial view could not find is not written back as `lost` — the
 * check does not know that — and is listed as unchecked instead; everything it
 * did find is a real answer and is stored.
 *
 * Git network operations (the fetch before a check) are bounded separately, by
 * the per-invocation timeout in `lib/repository/git.ts`.
 */
export interface CheckBudget {
  maxFiles: number;
  maxBytes: number;
  maxMilliseconds: number;
}

export const DEFAULT_CHECK_BUDGET: CheckBudget = {
  maxFiles: 2_000,
  maxBytes: 32 * 1024 * 1024,
  maxMilliseconds: 30_000,
};

/** One request for a whole space, so it may read more than one for a page. */
export const SPACE_CHECK_BUDGET: CheckBudget = {
  maxFiles: 5_000,
  maxBytes: 64 * 1024 * 1024,
  maxMilliseconds: 50_000,
};

export type BudgetLimit = 'files' | 'bytes' | 'time';

export interface BudgetUsage {
  filesRead: number;
  bytesRead: number;
  elapsedMs: number;
  /** The first limit that stopped the check, or null when nothing did. */
  limit: BudgetLimit | null;
}

class ReadBudget {
  readonly #budget: CheckBudget;
  readonly #startedAt = Date.now();
  filesRead = 0;
  bytesRead = 0;
  limit: BudgetLimit | null = null;

  constructor(budget: CheckBudget) {
    this.#budget = budget;
  }

  /** Whether another file may be read; records the limit the first time not. */
  canRead(): boolean {
    if (this.limit !== null) return false;
    if (this.filesRead >= this.#budget.maxFiles) this.limit = 'files';
    else if (this.bytesRead >= this.#budget.maxBytes) this.limit = 'bytes';
    else if (Date.now() - this.#startedAt >= this.#budget.maxMilliseconds) this.limit = 'time';
    return this.limit === null;
  }

  record(bytes: number): void {
    this.filesRead += 1;
    this.bytesRead += bytes;
  }

  usage(): BudgetUsage {
    return {
      filesRead: this.filesRead,
      bytesRead: this.bytesRead,
      elapsedMs: Date.now() - this.#startedAt,
      limit: this.limit,
    };
  }
}

/** Section identifiers are the same shape claims already accept. */
const SECTION_ID_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} ._/#-]{0,199}$/u;

/**
 * Readers for the stored `detail` blob.
 *
 * It is a JSON column, so it comes back as unknown values whatever was written
 * into it; a row written by an older release must not be able to turn a
 * confirm into a crash.
 */
function detailString(detail: Record<string, unknown> | null, key: string): string | null {
  const value = detail?.[key];
  return typeof value === 'string' ? value : null;
}

function detailNumber(detail: Record<string, unknown> | null, key: string): number | null {
  const value = detail?.[key];
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

const UNIQUE_VIOLATION = '23505';

function isUniqueViolation(error: unknown): boolean {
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

/* ------------------------------------------------------------------ */
/* Reads                                                               */
/* ------------------------------------------------------------------ */

export async function listAnchorsForPage(
  workspaceId: string,
  pageId: string,
): Promise<AnchorRecord[]> {
  const db = getDatabase();
  return db
    .select(anchorColumns)
    .from(anchors)
    .where(and(eq(anchors.workspaceId, workspaceId), eq(anchors.pageId, pageId)))
    .orderBy(asc(anchors.fileHint), asc(anchors.qualifiedName));
}

export async function getAnchorById(
  workspaceId: string,
  anchorId: string,
): Promise<AnchorRecord | null> {
  const db = getDatabase();
  const [row] = await db
    .select(anchorColumns)
    .from(anchors)
    .where(and(eq(anchors.workspaceId, workspaceId), eq(anchors.id, anchorId)))
    .limit(1);
  return row ?? null;
}

/**
 * How many anchors on each page are not `fresh`.
 *
 * Read in bulk for the whole workspace, because the page tree needs a number
 * per node and one query per node is how a sidebar becomes slow.
 */
export async function getStaleAnchorCounts(workspaceId: string): Promise<Map<string, number>> {
  const db = getDatabase();
  const rows = await db
    .select({ pageId: anchors.pageId, count: sql<number>`count(*)::int` })
    .from(anchors)
    .where(and(eq(anchors.workspaceId, workspaceId), ne(anchors.state, 'fresh')))
    .groupBy(anchors.pageId);
  return new Map(rows.map((row) => [row.pageId, row.count]));
}

export interface FallbackShare {
  total: number;
  fallback: number;
  /** Between 0 and 1; zero when the space has no anchors at all. */
  share: number;
}

/**
 * The share of a space's anchors sitting on the line-range fallback. Per space,
 * because the share describes one repository.
 *
 * Reported rather than merely recorded: a line range does not survive an edit
 * above it, so a repository where this number climbs is a repository where the
 * staleness badge is on its way to being noise. It is the early warning the
 * mechanism's design calls for.
 */
export async function getFallbackShare(
  workspaceId: string,
  spaceId: string,
): Promise<FallbackShare> {
  const db = getDatabase();
  const [row] = await db
    .select({
      total: sql<number>`count(*)::int`,
      fallback: sql<number>`count(*) filter (where ${anchors.fallback})::int`,
    })
    .from(anchors)
    .innerJoin(pages, eq(pages.id, anchors.pageId))
    .where(and(eq(anchors.workspaceId, workspaceId), eq(pages.spaceId, spaceId)));

  const total = row?.total ?? 0;
  const fallback = row?.fallback ?? 0;
  return { total, fallback, share: total === 0 ? 0 : fallback / total };
}

/* ------------------------------------------------------------------ */
/* Repository reads                                                    */
/* ------------------------------------------------------------------ */

interface RepositoryContext {
  dir: string;
  commit: string;
  ref: string;
  settings: ReturnType<typeof requireRepositorySettings>;
}

/** The space a page belongs to, with its settings, or `not_found`. */
async function spaceOfPage(
  workspaceId: string,
  pageId: string,
): Promise<{ id: string; settings: SpaceSettings }> {
  const db = getDatabase();
  const [row] = await db
    .select({ id: spaces.id, settings: spaces.settings })
    .from(pages)
    .innerJoin(spaces, eq(spaces.id, pages.spaceId))
    .where(and(eq(pages.id, pageId), eq(pages.workspaceId, workspaceId)))
    .limit(1);
  if (!row) throw new PageServiceError('not_found', 'Page not found');
  return row;
}

async function openRepository(
  spaceId: string,
  spaceSettings: SpaceSettings | null | undefined,
  requestedRef?: string | null,
): Promise<RepositoryContext> {
  const settings = requireRepositorySettings(spaceSettings);
  const ref = requestedRef && requestedRef.trim() !== '' ? requestedRef.trim() : settings.default_ref;
  const dir = await syncRepository(spaceId, settings);
  const commit = await resolveCommit(dir, ref, settings);
  return { dir, commit, ref, settings };
}

async function readSource(context: RepositoryContext, filePath: string): Promise<string | null> {
  const source = await readBlob(context.dir, context.commit, filePath, context.settings);
  if (source === null) return null;
  if (source.length > MAX_SOURCE_BYTES) return null;
  return source;
}

async function indexOneFile(
  context: RepositoryContext,
  filePath: string,
  budget?: ReadBudget,
): Promise<IndexedFile | null> {
  const source = await readSource(context, filePath);
  if (source === null) return null;
  budget?.record(source.length);
  const language = languageForPath(filePath);
  const declarations: Declaration[] =
    language === null ? [] : await extractDeclarations(language, source);
  return { path: filePath, source, declarations };
}

/** Lets other requests run between two synchronous parses. */
function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/**
 * Parses the revision's source files, within the check's budget.
 *
 * Only built when the cheap pass could not answer — the ladder's first rung
 * needs one file, and the overwhelming majority of anchors never leave it.
 * Files larger than `MAX_SOURCE_BYTES` are skipped from the tree listing,
 * before any of their bytes are read.
 */
async function buildRepositoryIndex(
  context: RepositoryContext,
  alreadyIndexed: readonly IndexedFile[],
  budget: ReadBudget,
): Promise<FileIndex> {
  const tree = await listTree(context.dir, context.commit, context.settings);
  const seen = new Set(alreadyIndexed.map((file) => file.path));
  const wanted = tree
    .filter((entry) => entry.size <= MAX_SOURCE_BYTES)
    .map((entry) => entry.path)
    .filter((entry) => SOURCE_EXTENSIONS.some((extension) => entry.toLowerCase().endsWith(extension)))
    .filter((entry) => isSafeRepoPath(entry) && !seen.has(entry));

  const files: IndexedFile[] = [...alreadyIndexed];
  for (const filePath of wanted) {
    if (!budget.canRead()) break;
    const indexed = await indexOneFile(context, filePath, budget);
    if (indexed !== null) files.push(indexed);
    await yieldToEventLoop();
  }
  return buildFileIndex(files);
}

/* ------------------------------------------------------------------ */
/* Creation                                                            */
/* ------------------------------------------------------------------ */

export interface CreateAnchorInput {
  workspaceId: string;
  pageId: string;
  actor: AnchorActor;
  file: string;
  qualifiedName?: string | null;
  kind?: string | null;
  lineStart?: number | null;
  lineEnd?: number | null;
  sectionId?: string | null;
  ref?: string | null;
}

function pickDeclaration(
  declarations: readonly Declaration[],
  qualifiedName: string,
  kind: string | null | undefined,
): Declaration {
  const named = declarations.filter((entry) => entry.qualifiedName === qualifiedName);
  const matching = kind ? named.filter((entry) => entry.kind === kind) : named;

  if (matching.length === 0) {
    throw new PageServiceError(
      'validation',
      `No declaration named ${qualifiedName} in that file`,
      {
        available: declarations.slice(0, 50).map((entry) => ({
          kind: entry.kind,
          qualified_name: entry.qualifiedName,
        })),
      },
    );
  }
  if (matching.length > 1) {
    throw new PageServiceError(
      'validation',
      `${qualifiedName} is declared more than once in that file; name its kind`,
      { kinds: matching.map((entry) => entry.kind) },
    );
  }
  // `matching` has exactly one element here; the index access is checked so
  // that `noUncheckedIndexedAccess` stays on for the whole file.
  const only = matching[0];
  if (!only) throw new PageServiceError('validation', `No declaration named ${qualifiedName}`);
  return only;
}

/**
 * Creates an anchor, resolving it against the repository first.
 *
 * Two shapes are accepted, and the first is strongly preferred: a declaration
 * (`file` plus `qualified_name`), or a line range (`file` plus
 * `line_start`/`line_end`) for a block that has no declaration to point at.
 */
export async function createAnchor(input: CreateAnchorInput): Promise<AnchorRecord> {
  const db = getDatabase();

  if (!isSafeRepoPath(input.file)) {
    throw new PageServiceError('validation', 'Unsupported repository path');
  }
  const sectionId = input.sectionId?.trim() ? input.sectionId.trim() : null;
  if (sectionId !== null && !SECTION_ID_PATTERN.test(sectionId)) {
    throw new PageServiceError('validation', 'Section identifier is not valid');
  }

  const [page] = await db
    .select({ id: pages.id, spaceId: spaces.id, settings: spaces.settings })
    .from(pages)
    .innerJoin(spaces, eq(spaces.id, pages.spaceId))
    .where(
      and(
        eq(pages.workspaceId, input.workspaceId),
        eq(pages.id, input.pageId),
        sql`${pages.deletedAt} is null`,
      ),
    )
    .limit(1);
  if (!page) throw new PageServiceError('not_found', 'Page not found');

  const values = await withRepositoryLock(page.spaceId, async () => {
    const context = await openRepository(page.spaceId, page.settings, input.ref);
    const source = await readSource(context, input.file);
    if (source === null) {
      throw new PageServiceError('validation', `File not found at ${context.ref}: ${input.file}`);
    }

    const language = languageForPath(input.file);

    if (input.qualifiedName && input.qualifiedName.trim() !== '') {
      if (language === null) {
        throw new PageServiceError(
          'validation',
          'No grammar for that file; anchor it by line range instead',
        );
      }
      const declarations = await extractDeclarations(language, source);
      const declaration = pickDeclaration(declarations, input.qualifiedName.trim(), input.kind);
      return {
        language,
        kind: declaration.kind,
        qualifiedName: declaration.qualifiedName,
        container: declaration.container,
        tokenHash: declaration.tokenHash,
        bodyHash: declaration.bodyHash,
        bodyTokenCount: declaration.bodyTokenCount,
        lineStart: declaration.startLine,
        lineEnd: declaration.endLine,
        fallback: false,
        ref: context.ref,
      };
    }

    if (
      typeof input.lineStart === 'number' &&
      typeof input.lineEnd === 'number' &&
      input.lineStart > 0
    ) {
      const range = lineRangeAnchor(source, input.lineStart, input.lineEnd);
      if (range === null) {
        throw new PageServiceError(
          'validation',
          `Lines ${input.lineStart}–${input.lineEnd} are not in that file`,
        );
      }
      return {
        language: language ?? 'none',
        kind: 'lines',
        qualifiedName: `${input.file}:${range.lineStart}-${range.lineEnd}`,
        container: null,
        tokenHash: range.hash,
        bodyHash: null,
        bodyTokenCount: 0,
        lineStart: range.lineStart,
        lineEnd: range.lineEnd,
        fallback: true,
        ref: context.ref,
      };
    }

    throw new PageServiceError(
      'validation',
      'An anchor needs either a qualified name or a line range',
    );
  });

  try {
    const [row] = await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(anchors)
        .values({
          workspaceId: input.workspaceId,
          pageId: input.pageId,
          sectionId,
          language: values.language,
          kind: values.kind,
          qualifiedName: values.qualifiedName,
          container: values.container,
          fileHint: input.file,
          tokenHash: values.tokenHash,
          bodyHash: values.bodyHash,
          bodyTokenCount: values.bodyTokenCount,
          lineStart: values.lineStart,
          lineEnd: values.lineEnd,
          fallback: values.fallback,
          state: 'fresh',
          detail: { reason: 'identity_matched', file: input.file } satisfies AnchorDetail,
          lastCheckedRef: values.ref,
          lastCheckedAt: new Date(),
          createdByType: input.actor.type,
          createdById: input.actor.id,
        })
        .returning(anchorColumns);

      const created = inserted[0];
      if (!created) throw new PageServiceError('conflict', 'The anchor could not be created');

      await recordAudit(
        {
          workspaceId: input.workspaceId,
          actorType: input.actor.type,
          actorId: input.actor.id,
          action: 'anchor.created',
          target: created.id,
          metadata: {
            page_id: input.pageId,
            section_id: sectionId,
            file: input.file,
            qualified_name: values.qualifiedName,
            kind: values.kind,
            fallback: values.fallback,
            ref: values.ref,
          },
        },
        tx,
      );

      return inserted;
    });

    if (!row) throw new PageServiceError('conflict', 'The anchor could not be created');
    return row;
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new PageServiceError('conflict', 'That target is already anchored on this section');
    }
    throw error;
  }
}

/* ------------------------------------------------------------------ */
/* Deletion                                                            */
/* ------------------------------------------------------------------ */

export interface DeleteAnchorInput {
  workspaceId: string;
  anchorId: string;
  actor: AnchorActor;
}

export async function deleteAnchor(input: DeleteAnchorInput): Promise<AnchorRecord> {
  const db = getDatabase();

  return db.transaction(async (tx) => {
    const deleted = await tx
      .delete(anchors)
      .where(and(eq(anchors.workspaceId, input.workspaceId), eq(anchors.id, input.anchorId)))
      .returning(anchorColumns);

    const row = deleted[0];
    if (!row) throw new PageServiceError('not_found', 'Anchor not found');

    await recordAudit(
      {
        workspaceId: input.workspaceId,
        actorType: input.actor.type,
        actorId: input.actor.id,
        action: 'anchor.deleted',
        target: row.id,
        metadata: {
          page_id: row.pageId,
          file: row.fileHint,
          qualified_name: row.qualifiedName,
        },
      },
      tx,
    );

    return row;
  });
}

/* ------------------------------------------------------------------ */
/* Checking                                                            */
/* ------------------------------------------------------------------ */

function toTarget(record: AnchorRecord): AnchorTarget {
  return {
    language: languageForPath(record.fileHint),
    kind: record.kind,
    qualifiedName: record.qualifiedName,
    container: record.container,
    fileHint: record.fileHint,
    tokenHash: record.tokenHash,
    bodyHash: record.bodyHash,
    bodyTokenCount: record.bodyTokenCount,
    fallback: record.fallback,
    lineStart: record.lineStart,
    lineEnd: record.lineEnd,
  };
}

export interface CheckAnchorsInput {
  workspaceId: string;
  pageId: string;
  actor: AnchorActor;
  ref?: string | null;
  /** False to answer without writing the states down. */
  store?: boolean;
  /** Overrides parts of `DEFAULT_CHECK_BUDGET`; tests use it to hit a limit. */
  budget?: Partial<CheckBudget>;
}

export interface CheckAnchorsResult {
  checkedAt: Date;
  ref: string;
  commit: string;
  anchors: AnchorRecord[];
  fallbackShare: FallbackShare;
  /** False when the read budget ran out before every anchor could be resolved. */
  complete: boolean;
  /** Anchors the partial view could not place; their stored state is unchanged. */
  uncheckedAnchorIds: string[];
  budget: BudgetUsage;
}

/**
 * Recomputes every anchor on one page and writes the result back.
 *
 * The repository is read twice at most: once for the files the anchors already
 * point at, and — only if something failed to resolve there — once more for
 * the whole tree, which is what the move and rename stages need. A page whose
 * anchors are all still where they were never pays for the second pass. Both
 * passes draw on one `CheckBudget`.
 */
export async function checkPageAnchors(input: CheckAnchorsInput): Promise<CheckAnchorsResult> {
  const space = await spaceOfPage(input.workspaceId, input.pageId);
  const existing = await listAnchorsForPage(input.workspaceId, input.pageId);
  return checkAnchors(input, space, existing, { action: 'anchor.checked', target: input.pageId });
}

/** Most anchors one request looks at; those checked longest ago come first. */
const MAX_SPACE_ANCHORS = 5_000;

/** The same for every page of a space that is in use, in one go. */
export async function checkSpaceAnchors(
  input: Omit<CheckAnchorsInput, 'pageId'> & { space: { id: string; key: string; settings: SpaceSettings } },
): Promise<{ result: CheckAnchorsResult; titles: Map<string, string> }> {
  const rows = await getDatabase()
    .select({ anchor: anchorColumns, title: pages.title })
    .from(anchors)
    .innerJoin(pages, eq(pages.id, anchors.pageId))
    .where(
      and(
        eq(anchors.workspaceId, input.workspaceId),
        eq(pages.spaceId, input.space.id),
        isNull(pages.deletedAt),
        isNull(pages.archivedAt),
      ),
    )
    // A check that ran out of its budget goes on from where it stopped.
    .orderBy(sql`${anchors.lastCheckedAt} asc nulls first`, anchors.id)
    .limit(MAX_SPACE_ANCHORS);
  const result = await checkAnchors(input, input.space, rows.map((row) => row.anchor), {
    action: 'anchor.space_checked',
    target: input.space.id,
    metadata: { space: input.space.key },
  });
  return { result, titles: new Map(rows.map((row) => [row.anchor.pageId, row.title])) };
}

async function checkAnchors(
  input: Omit<CheckAnchorsInput, 'pageId'>,
  space: { id: string; settings: SpaceSettings },
  existing: AnchorRecord[],
  audit: { action: string; target: string; metadata?: Record<string, unknown> },
): Promise<CheckAnchorsResult> {
  const db = getDatabase();
  const budgetLimits: CheckBudget = { ...DEFAULT_CHECK_BUDGET, ...input.budget };

  if (existing.length === 0) {
    const settings = requireRepositorySettings(space.settings);
    return {
      checkedAt: new Date(),
      ref: input.ref?.trim() || settings.default_ref,
      commit: '',
      anchors: [],
      fallbackShare: await getFallbackShare(input.workspaceId, space.id),
      complete: true,
      uncheckedAnchorIds: [],
      budget: { filesRead: 0, bytesRead: 0, elapsedMs: 0, limit: null },
    };
  }

  const { context, resolutions, usage } = await withRepositoryLock(space.id, async () => {
    const opened = await openRepository(space.id, space.settings, input.ref);
    const budget = new ReadBudget(budgetLimits);

    const hinted = [...new Set(existing.map((anchor) => anchor.fileHint))];
    const nearby: IndexedFile[] = [];
    for (const filePath of hinted) {
      if (!budget.canRead()) break;
      const indexed = await indexOneFile(opened, filePath, budget);
      if (indexed !== null) nearby.push(indexed);
    }

    let index = buildFileIndex(nearby);
    const results = new Map(existing.map((anchor) => [anchor.id, resolveAnchor(toTarget(anchor), index)]));

    // Anything the cheap pass could not find may have moved or been renamed;
    // only those need the repository-wide view.
    const unresolved = existing.filter((anchor) => results.get(anchor.id)?.state === 'lost');
    if (unresolved.length > 0 && budget.canRead()) {
      index = await buildRepositoryIndex(opened, nearby, budget);
      for (const anchor of unresolved) {
        results.set(anchor.id, resolveAnchor(toTarget(anchor), index));
      }
    }

    return { context: opened, resolutions: results, usage: budget.usage() };
  });

  const complete = usage.limit === null;
  // With a partial view, "not found" means "not found in what was read".
  const unchecked = complete
    ? []
    : existing.filter((anchor) => (resolutions.get(anchor.id)?.state ?? 'lost') === 'lost');
  const uncheckedIds = new Set(unchecked.map((anchor) => anchor.id));

  const checkedAt = new Date();
  const updated: AnchorRecord[] = [];

  await db.transaction(async (tx) => {
    for (const anchor of existing) {
      const resolution = resolutions.get(anchor.id);
      if (!resolution) continue;
      if (uncheckedIds.has(anchor.id)) {
        updated.push(anchor);
        continue;
      }

      if (input.store === false) {
        updated.push({
          ...anchor,
          state: resolution.state,
          detail: { ...resolution.detail },
          lastCheckedRef: context.ref,
          lastCheckedAt: checkedAt,
        });
        continue;
      }
      const rows = await tx
        .update(anchors)
        .set({
          state: resolution.state,
          detail: { ...resolution.detail },
          lastCheckedRef: context.ref,
          lastCheckedAt: checkedAt,
          updatedAt: checkedAt,
        })
        .where(and(eq(anchors.workspaceId, input.workspaceId), eq(anchors.id, anchor.id)))
        .returning(anchorColumns);

      const row = rows[0];
      if (row) updated.push(row);
    }

    const counts = updated
      .filter((anchor) => !uncheckedIds.has(anchor.id))
      .reduce<Record<string, number>>((accumulator, anchor) => {
        accumulator[anchor.state] = (accumulator[anchor.state] ?? 0) + 1;
        return accumulator;
      }, {});

    await recordAudit(
      {
        workspaceId: input.workspaceId,
        actorType: input.actor.type,
        actorId: input.actor.id,
        action: audit.action,
        target: audit.target,
        metadata: {
          ...audit.metadata,
          ...(input.store === false ? { stored: false } : {}),
          ref: context.ref,
          commit: context.commit,
          checked: updated.length - unchecked.length,
          ...counts,
          complete,
          ...(complete
            ? {}
            : { limit: usage.limit, unchecked: unchecked.length, files_read: usage.filesRead }),
        },
      },
      tx,
    );
  });

  return {
    checkedAt,
    ref: context.ref,
    commit: context.commit,
    anchors: updated,
    fallbackShare: await getFallbackShare(input.workspaceId, space.id),
    complete,
    uncheckedAnchorIds: [...uncheckedIds],
    budget: usage,
  };
}

/* ------------------------------------------------------------------ */
/* Confirmation                                                        */
/* ------------------------------------------------------------------ */

export interface ConfirmAnchorInput {
  workspaceId: string;
  anchorId: string;
  actor: AnchorActor;
  ref?: string | null;
}

/**
 * Clears a flag after a person or an agent has reviewed it.
 *
 * This is the only path that moves an anchor onto a new declaration, and it is
 * deliberately an explicit act: the reviewer has read the change and says the
 * documentation still describes the code. A `lost` anchor cannot be confirmed
 * — there is nothing to re-baseline against, and the honest answer is to fix
 * the page or delete the anchor.
 */
export async function confirmAnchor(input: ConfirmAnchorInput): Promise<AnchorRecord> {
  const db = getDatabase();
  const anchor = await getAnchorById(input.workspaceId, input.anchorId);
  if (!anchor) throw new PageServiceError('not_found', 'Anchor not found');
  const space = await spaceOfPage(input.workspaceId, anchor.pageId);

  const rebaselined = await withRepositoryLock(space.id, async () => {
    const context = await openRepository(space.id, space.settings, input.ref);

    // Where to look now: the file the last check found it in, falling back to
    // the file the anchor still names.
    const detail = anchor.detail;
    const movedTo = detailString(detail, 'moved_to');
    const lastFile = detailString(detail, 'file');
    const file =
      movedTo !== null && isSafeRepoPath(movedTo)
        ? movedTo
        : lastFile !== null && isSafeRepoPath(lastFile)
          ? lastFile
          : anchor.fileHint;

    const source = await readSource(context, file);
    if (source === null) {
      throw new PageServiceError('validation', `File not found at ${context.ref}: ${file}`);
    }

    if (anchor.fallback) {
      const start = detailNumber(detail, 'line_start') ?? anchor.lineStart;
      const end = detailNumber(detail, 'line_end') ?? anchor.lineEnd;
      if (typeof start !== 'number' || typeof end !== 'number') {
        throw new PageServiceError('validation', 'This anchor has no line range to re-baseline');
      }
      const range = lineRangeAnchor(source, start, end);
      if (range === null) {
        throw new PageServiceError('validation', 'Those lines are no longer in the file');
      }
      return {
        fileHint: file,
        kind: anchor.kind,
        qualifiedName: `${file}:${range.lineStart}-${range.lineEnd}`,
        container: anchor.container,
        language: anchor.language,
        tokenHash: range.hash,
        bodyHash: null,
        bodyTokenCount: 0,
        lineStart: range.lineStart,
        lineEnd: range.lineEnd,
        ref: context.ref,
      };
    }

    const language = languageForPath(file);
    if (language === null) {
      throw new PageServiceError('validation', 'No grammar for that file');
    }

    const declarations = await extractDeclarations(language, source);
    const name = detailString(detail, 'renamed_to') ?? anchor.qualifiedName;
    const found =
      declarations.find((entry) => entry.qualifiedName === name && entry.kind === anchor.kind) ??
      declarations.find((entry) => entry.qualifiedName === name);

    if (!found) {
      throw new PageServiceError(
        'validation',
        'That declaration is gone; fix the page or delete the anchor',
      );
    }

    return {
      fileHint: file,
      kind: found.kind,
      qualifiedName: found.qualifiedName,
      container: found.container,
      language,
      tokenHash: found.tokenHash,
      bodyHash: found.bodyHash,
      bodyTokenCount: found.bodyTokenCount,
      lineStart: found.startLine,
      lineEnd: found.endLine,
      ref: context.ref,
    };
  });

  const now = new Date();

  return db.transaction(async (tx) => {
    const rows = await tx
      .update(anchors)
      .set({
        fileHint: rebaselined.fileHint,
        kind: rebaselined.kind,
        qualifiedName: rebaselined.qualifiedName,
        container: rebaselined.container,
        language: rebaselined.language,
        tokenHash: rebaselined.tokenHash,
        bodyHash: rebaselined.bodyHash,
        bodyTokenCount: rebaselined.bodyTokenCount,
        lineStart: rebaselined.lineStart,
        lineEnd: rebaselined.lineEnd,
        state: 'fresh',
        detail: {
          reason: 'identity_matched',
          file: rebaselined.fileHint,
          line_start: rebaselined.lineStart ?? undefined,
          line_end: rebaselined.lineEnd ?? undefined,
        } satisfies AnchorDetail,
        lastCheckedRef: rebaselined.ref,
        lastCheckedAt: now,
        updatedAt: now,
      })
      .where(and(eq(anchors.workspaceId, input.workspaceId), eq(anchors.id, input.anchorId)))
      .returning(anchorColumns);

    const row = rows[0];
    if (!row) throw new PageServiceError('not_found', 'Anchor not found');

    await recordAudit(
      {
        workspaceId: input.workspaceId,
        actorType: input.actor.type,
        actorId: input.actor.id,
        action: 'anchor.confirmed',
        target: row.id,
        metadata: {
          page_id: row.pageId,
          previous_state: anchor.state,
          previous_qualified_name: anchor.qualifiedName,
          previous_file: anchor.fileHint,
          file: row.fileHint,
          qualified_name: row.qualifiedName,
          ref: rebaselined.ref,
        },
      },
      tx,
    );

    return row;
  });
}
