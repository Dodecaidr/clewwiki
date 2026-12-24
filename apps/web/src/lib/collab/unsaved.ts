import 'server-only';

import { and, desc, eq } from 'drizzle-orm';
import * as Y from 'yjs';
import { pageCollabStates, pageRevisions, pageUnsavedTexts } from '@clewwiki/db';

import { boundedText } from '../bounded';
import { getDatabase } from '../db';
import { PageServiceError } from '../pages/errors';
import type { PageRecord } from '../pages/service';

/**
 * Text typed in a live session and never saved, over a version of the page that
 * is no longer the current one.
 *
 * It is not merged: the document it lives in describes the old text. It is not
 * thrown away either — it is set aside, and whoever opens the editor next sees
 * what was typed and decides what to do with it.
 */

export interface UnsavedText {
  id: string;
  baseVersion: number;
  typedAt: Date;
  /** The page as it was when the typing started. */
  before: string;
  /** What it would have become. Null when the stored document cannot be read. */
  after: string | null;
}

/** Most texts kept aside, and shown, for one page. */
const MAX_ASIDE = 50;

/** Sets a document aside, and drops the live state it came from in the same step. */
export async function setAside(input: {
  pageId: string;
  workspaceId: string;
  baseVersion: number;
  state: Uint8Array;
  typedAt: Date;
}): Promise<void> {
  await getDatabase().transaction(async (tx) => {
    await tx.insert(pageUnsavedTexts).values(input);
    await tx.delete(pageCollabStates).where(eq(pageCollabStates.pageId, input.pageId));
  });
}

/**
 * Sets aside a document that a browser kept to itself, leaving the live state
 * alone. Not a second time: most of it may have been set aside with the session
 * it was typed in.
 */
export async function keepAside(input: Parameters<typeof setAside>[0]): Promise<void> {
  const [version] = await getDatabase()
    .select({ version: pageRevisions.version })
    .from(pageRevisions)
    .where(and(eq(pageRevisions.pageId, input.pageId), eq(pageRevisions.version, input.baseVersion)));
  if (!version) throw new PageServiceError('validation', 'The page has no such version');
  const own = new Y.Doc();
  try {
    Y.applyUpdate(own, input.state);
  } catch {
    throw new PageServiceError('validation', 'The document could not be read');
  } finally {
    own.destroy();
  }
  const rows = await getDatabase()
    .select({ state: pageUnsavedTexts.state })
    .from(pageUnsavedTexts)
    .where(and(eq(pageUnsavedTexts.workspaceId, input.workspaceId), eq(pageUnsavedTexts.pageId, input.pageId)))
    .orderBy(desc(pageUnsavedTexts.typedAt))
    .limit(MAX_ASIDE);
  if (rows.length >= MAX_ASIDE) {
    throw new PageServiceError('conflict', 'Too much unsaved text is kept for this page; delete some of it first');
  }
  for (const row of rows) {
    const doc = new Y.Doc();
    try {
      Y.applyUpdate(doc, row.state);
      if (Y.snapshotContainsUpdate(Y.snapshot(doc), input.state)) return;
    } catch {
      // Unreadable: it cannot stand in for this one.
    } finally {
      doc.destroy();
    }
  }
  await getDatabase().insert(pageUnsavedTexts).values(input);
}

/** Whether anything is set aside for a page. */
export async function hasUnsavedText(page: Pick<PageRecord, 'id' | 'workspaceId' | 'contentHash'>): Promise<boolean> {
  const rows = await getDatabase()
    .select({ id: pageUnsavedTexts.id })
    .from(pageUnsavedTexts)
    .innerJoin(
      pageRevisions,
      and(eq(pageRevisions.pageId, pageUnsavedTexts.pageId), eq(pageRevisions.version, pageUnsavedTexts.baseVersion)),
    )
    .where(and(eq(pageUnsavedTexts.workspaceId, page.workspaceId), eq(pageUnsavedTexts.pageId, page.id)))
    .limit(1);
  if (rows.length > 0) return true;
  // Not set aside yet: that is done by whoever opens the editor next.
  const [state] = await getDatabase()
    .select({ base: pageCollabStates.baseContentHash })
    .from(pageCollabStates)
    .where(and(eq(pageCollabStates.workspaceId, page.workspaceId), eq(pageCollabStates.pageId, page.id)));
  return state !== undefined && state.base !== page.contentHash;
}

/**
 * Sets aside the stored state of a page whose text has changed underneath it.
 * True when there was one. The delete decides between two readers who find it
 * together, so the text is set aside once.
 */
export async function setAsideOutdated(page: Pick<PageRecord, 'id' | 'contentHash'>): Promise<boolean> {
  return getDatabase().transaction(async (tx) => {
    const [saved] = await tx
      .select()
      .from(pageCollabStates)
      .where(eq(pageCollabStates.pageId, page.id))
      .limit(1)
      .for('update');
    if (!saved || saved.baseContentHash === page.contentHash) return false;
    await tx.insert(pageUnsavedTexts).values({
      pageId: saved.pageId,
      workspaceId: saved.workspaceId,
      baseVersion: saved.baseVersion,
      state: saved.state,
      typedAt: saved.updatedAt,
    });
    await tx.delete(pageCollabStates).where(eq(pageCollabStates.pageId, page.id));
    return true;
  });
}

/** What was set aside for a page, newest first, as Markdown. */
export async function listUnsavedTexts(page: PageRecord): Promise<UnsavedText[]> {
  const rows = await getDatabase()
    .select({
      id: pageUnsavedTexts.id,
      baseVersion: pageUnsavedTexts.baseVersion,
      typedAt: pageUnsavedTexts.typedAt,
      state: pageUnsavedTexts.state,
      before: pageRevisions.body,
    })
    .from(pageUnsavedTexts)
    .innerJoin(
      pageRevisions,
      and(eq(pageRevisions.pageId, pageUnsavedTexts.pageId), eq(pageRevisions.version, pageUnsavedTexts.baseVersion)),
    )
    .where(and(eq(pageUnsavedTexts.workspaceId, page.workspaceId), eq(pageUnsavedTexts.pageId, page.id)))
    .orderBy(desc(pageUnsavedTexts.typedAt))
    .limit(MAX_ASIDE);
  if (rows.length === 0) return [];

  // The editor's schema, needed only here and only when there is something to read.
  const { bindBase, serializeShared } = await import('@/components/editor/collab/initial-state');
  const texts = rows.map(({ state, ...row }): UnsavedText => {
    const doc = new Y.Doc();
    try {
      Y.applyUpdate(doc, state);
      const parsed = boundedText('base', row.before, () => bindBase(row.before));
      return { ...row, after: parsed ? serializeShared(doc, parsed) : null };
    } catch (error) {
      console.error('[collab] an unsaved text could not be read', error);
      return { ...row, after: null };
    } finally {
      doc.destroy();
    }
  });
  // Somebody else in the session saved it meanwhile: there is nothing to offer.
  const kept = texts.filter((text) => text.after === null || text.after.trim() !== page.body.trim());
  for (const text of texts) if (!kept.includes(text)) await deleteUnsavedText(page, text.id);
  return kept;
}

export async function deleteUnsavedText(page: Pick<PageRecord, 'id' | 'workspaceId'>, id: string): Promise<boolean> {
  const rows = await getDatabase()
    .delete(pageUnsavedTexts)
    .where(
      and(
        eq(pageUnsavedTexts.id, id),
        eq(pageUnsavedTexts.pageId, page.id),
        eq(pageUnsavedTexts.workspaceId, page.workspaceId),
      ),
    )
    .returning({ id: pageUnsavedTexts.id });
  return rows.length > 0;
}
