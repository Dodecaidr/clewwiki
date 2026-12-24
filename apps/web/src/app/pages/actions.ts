'use server';

import { PAGE_BODY_MAX_LENGTH } from '@clewwiki/content/guide';
import type { BlockIssue } from '@clewwiki/content/blocks';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';

import { mentionLinker } from '@/lib/mentions/service';
import { acquireClaim, releaseClaim } from '@/lib/claims/service';
import { saveRoom } from '@/lib/collab/rooms';
import { blockIssuesFromDetails } from '@/lib/pages/content-blocks';
import { isPageServiceError } from '@/lib/pages/errors';
import { renderMarkdown } from '@/lib/pages/markdown';
import { renderLabels } from '@/lib/pages/render-labels';
import { createdBefore, createPage, deletePage, linkPages, movePageToSpace, updatePage } from '@/lib/pages/service';
import { canManageSpace, mayDelete } from '@/lib/roles';
import { getWriterSession } from '@/lib/session';
import { spaceHref, spacePageHref } from '@/lib/spaces/urls';
import { findPage, findSpaceById, findSpaceByKey } from '@/lib/spaces/visibility';
import { canViewPage } from '@/lib/spaces/guards';
import { issueLinker, readTrackers } from '@/lib/trackers/settings';

/**
 * The write actions behind the page forms.
 *
 * Each one re-checks the session itself. The redirect a page component
 * performs is a UI affordance; the check here is the control, because a form
 * post arrives at the action directly and never passes through the page.
 *
 * A page is placed by choosing its parent from its space's tree; the form sends
 * at most one path segment, never a whole path, so a subsection is made by
 * picking where it goes rather than by typing where it is.
 */

export interface PageFormState {
  error?: string;
  /** Set when the service rejected the write for a reason worth quoting. */
  message?: string;
  /**
   * The chart and Mermaid blocks the service refused, in the same shape the
   * REST API reports them, so the editor can point at each one.
   */
  blockIssues?: BlockIssue[];
}

const kindSchema = z.enum(['technical', 'human']);

const fieldsSchema = z.object({
  title: z.string().trim().min(1).max(300),
  /** One path segment. Empty means "derive it from the title" on create, "keep it" on edit. */
  segment: z.string().trim().max(80).optional(),
  parentId: z.uuid().optional(),
  kind: kindSchema,
  summary: z.string().trim().max(2_000).optional(),
  body: z.string().max(PAGE_BODY_MAX_LENGTH),
});

const createSchema = fieldsSchema.extend({
  spaceKey: z.string().trim().min(1).max(20),
});

const updateSchema = fieldsSchema.extend({
  pageId: z.uuid(),
  baseContentHash: z.string().length(64),
  /**
   * Set when the form is saved from inside a live session: the browser's
   * connection to it, and the state of the shared document the body was
   * serialised from. The save then goes through the session and its claim.
   */
  collabClient: z.uuid().optional(),
  collabStateVector: z.string().min(1).max(1_500_000).optional(),
    note: z.string().max(1_000).optional(),
  /**
   * The lease the open editor is holding. Absent when the form was submitted
   * without the browser having taken one — with scripting off, for instance —
   * in which case the action takes one for the duration of the save.
   */
  claimId: z.uuid().optional(),
  /**
   * The fields this person changed, by name. Only those are written: somebody
   * else may have renamed the page since the form was opened, and a form that
   * sends back every field it was rendered with would undo that. Absent without
   * the browser's script, when everything on the form is taken as meant.
   */
  changed: z
    .string()
    .max(200)
    .transform((value) => new Set(value.split(' ')))
    .optional(),
});

function formString(formData: FormData, key: string): string | undefined {
  const value = formData.get(key);
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : value;
}

/**
 * The page body as the editor sent it.
 *
 * A browser normalises every line break in submitted form fields to CRLF, so a
 * body sent as plain field text would come back with `\r\n` where the page had
 * `\n` — a rewrite of every line on a save that changed nothing. The editor
 * therefore sends the body JSON-encoded (`bodyEncoding=json`), where line breaks
 * are escapes the browser leaves alone; a plain `body` field is still accepted
 * for a form posted without the editor's script.
 */
function bodyFrom(formData: FormData): unknown {
  const raw = formData.get('body') ?? '';
  if (formData.get('bodyEncoding') !== 'json' || typeof raw !== 'string') return raw;
  try {
    const decoded: unknown = JSON.parse(raw);
    return typeof decoded === 'string' ? decoded : null;
  } catch {
    return null;
  }
}

async function requireWriter() {
  const session = await getWriterSession();
  if (!session) return null;
  // Both roles may write, in every space. Per-space permissions are a later
  // step; today the distinctions are token issuance and space administration,
  // which stay with admins.
  return session;
}

function toFormState(error: unknown): PageFormState {
  if (isPageServiceError(error)) {
    // The page is there; it is the hold on it that has ended.
    if (error.details?.reason === 'claim_ended') return { error: 'claim_lost' };
    const blockIssues = error.code === 'validation' ? blockIssuesFromDetails(error.details) : [];
    return {
      error: error.code,
      message: error.message,
      ...(blockIssues.length > 0 ? { blockIssues } : {}),
    };
  }
  console.error('[pages] action failed', error);
  return { error: 'generic' };
}

/** Every route renders on request; this drops any cached render of them at once. */
function revalidateWiki(): void {
  revalidatePath('/', 'layout');
}

export async function createPageAction(
  _prevState: PageFormState,
  formData: FormData,
): Promise<PageFormState> {
  const session = await requireWriter();
  if (!session) return { error: 'forbidden' };

  const parsed = createSchema.safeParse({
    spaceKey: formData.get('spaceKey'),
    title: formData.get('title'),
    segment: formString(formData, 'segment'),
    parentId: formString(formData, 'parentId'),
    kind: formData.get('kind') ?? 'technical',
    summary: formString(formData, 'summary'),
    body: bodyFrom(formData),
  });

  if (!parsed.success) {
    return { error: 'validation' };
  }

  const space = await findSpaceByKey(session, parsed.data.spaceKey);
  if (!space) return { error: 'not_found' };

  // The form sends the id the page is to have, so that pressing Create again
  // after an answer that never came leads to the page instead of making another.
  const id = z.uuid().safeParse(formData.get('newId')).data;
  const already = id === undefined ? 'free' : await createdBefore(id, session.workspace.id, session.userId, parsed.data);
  if (already === 'same') redirect(spacePageHref(space.key, id!));

  let created: { id: string };
  try {
    created = await createPage({
      ...(already === 'free' && id !== undefined ? { id } : {}),
      origin: 'editor',
      workspaceId: session.workspace.id,
      spaceId: space.id,
      actor: { type: 'user', id: session.userId },
      title: parsed.data.title,
      // One segment, joined onto the parent's path or made top-level. Left
      // empty, the service generates it from the title — transliterating
      // Cyrillic — and numbers it when that path is already taken.
      slug: parsed.data.segment,
      parentId: parsed.data.parentId ?? null,
      kind: parsed.data.kind,
      body: parsed.data.body,
      summary: parsed.data.summary ?? null,
    });
  } catch (error) {
    // The same press may have arrived twice at once.
    if (id === undefined || (await createdBefore(id, session.workspace.id, session.userId, parsed.data)) !== 'same') return toFormState(error);
    created = { id };
  }

  revalidateWiki();
  redirect(spacePageHref(space.key, created.id));
}

export async function updatePageAction(
  _prevState: PageFormState,
  formData: FormData,
): Promise<PageFormState> {
  const session = await requireWriter();
  if (!session) return { error: 'forbidden' };

  const parsed = updateSchema.safeParse({
    pageId: formData.get('pageId'),
    baseContentHash: formData.get('baseContentHash'),
    claimId: formString(formData, 'claimId'),
    collabClient: formString(formData, 'collabClient'),
    collabStateVector: formString(formData, 'collabStateVector'),
    changed: formData.get('changed') ?? undefined,
    note: formString(formData, 'note'),
    title: formData.get('title'),
    segment: formString(formData, 'segment'),
    parentId: formString(formData, 'parentId'),
    kind: formData.get('kind') ?? 'technical',
    summary: formString(formData, 'summary'),
    body: bodyFrom(formData),
  });

  if (!parsed.success) {
    return { error: 'validation' };
  }
  const meant = <T,>(field: string, value: T): T | undefined =>
    parsed.data.changed && !parsed.data.changed.has(field) ? undefined : value;
  const fields = {
    title: meant('title', parsed.data.title),
    summary: meant('summary', parsed.data.summary ?? null),
    kind: meant('kind', parsed.data.kind),
    parentId: meant('parent', parsed.data.parentId ?? null),
    path: meant('segment', parsed.data.segment),
  };
  // A page in a space this person cannot see is, to them, a page that is not there.
  if (!(await canViewPage(session, parsed.data.pageId))) return { error: 'not_found' };

  if (parsed.data.collabClient && parsed.data.collabStateVector) {
    // The page is being edited by several people at once. The session holds the
    // claim for all of them, so the save is the session's, by this person —
    // and the lease handling below, which is about one editor, does not apply.
    let savedSpaceId: string;
    try {
      const result = await saveRoom({
        workspaceId: session.workspace.id,
        pageId: parsed.data.pageId,
        clientId: parsed.data.collabClient,
        user: { id: session.userId, name: session.name },
        body: parsed.data.body,
        stateVector: parsed.data.collabStateVector,
        ...fields,
        note: parsed.data.note,
      });
      savedSpaceId = result.page.spaceId;
    } catch (error) {
      return toFormState(error);
    }
    const savedSpace = await findSpaceById(session, savedSpaceId);
    revalidateWiki();
    redirect(savedSpace ? spacePageHref(savedSpace.key, parsed.data.pageId) : '/');
  }

  const actor = { type: 'user' as const, id: session.userId, label: session.name };

  // A save needs a lease. The editor normally already holds one; when it does
  // not — scripting off, or a form restored from the back button — the action
  // takes one for the length of the write, so the save is still refused if
  // someone else is holding the page rather than quietly overwriting them.
  let claimId = parsed.data.claimId ?? null;
  let takenHere = false;
  let spaceId: string;

  try {
    if (!claimId) {
      const { claim } = await acquireClaim({
        workspaceId: session.workspace.id,
        pageId: parsed.data.pageId,
        actor,
        settings: session.workspace.settings,
      });
      claimId = claim.id;
      takenHere = true;
    }

    const updated = await updatePage({
      workspaceId: session.workspace.id,
      pageId: parsed.data.pageId,
      actor: { type: 'user', id: session.userId },
      ...fields,
      body: parsed.data.body,
      claimId,
      // The form carries the hash it was rendered from, so a save built on a
      // page someone else has since changed is refused rather than winning.
      baseContentHash: parsed.data.baseContentHash,
      note: parsed.data.note,
      origin: 'editor',
    });
    spaceId = updated.spaceId;
  } catch (error) {
    // A lease taken for this save alone goes back even when the save failed;
    // one the editor was already holding stays, so the author can fix the
    // problem and try again without losing the page.
    if (takenHere && claimId) {
      await releaseClaimQuietly(session.workspace.id, claimId, actor);
    }
    return toFormState(error);
  }

  // The editor is done with the page: the lease goes back rather than waiting
  // out its TTL while nobody is editing.
  await releaseClaimQuietly(session.workspace.id, claimId, actor);

  const space = await findSpaceById(session, spaceId);
  revalidateWiki();
  redirect(space ? spacePageHref(space.key, parsed.data.pageId) : '/');
}

/**
 * Releases a lease without letting that failure become the user's problem.
 *
 * The write it belonged to has already committed; a claim that could not be
 * handed back expires on its own, and reporting it as a failed save would be
 * both wrong and alarming.
 */
async function releaseClaimQuietly(
  workspaceId: string,
  claimId: string,
  actor: { type: 'user'; id: string; label: string },
): Promise<void> {
  try {
    await releaseClaim({ workspaceId, claimId, actor });
  } catch (error) {
    console.error('[pages] claim could not be released after a save', error);
  }
}

export async function deletePageAction(
  _prevState: PageFormState,
  formData: FormData,
): Promise<PageFormState> {
  const session = await requireWriter();
  if (!session) return { error: 'forbidden' };

  const parsed = z.object({ pageId: z.uuid() }).safeParse({ pageId: formData.get('pageId') });
  if (!parsed.success) return { error: 'validation' };

  if (!mayDelete(session)) return { error: 'forbidden' };

  const page = await findPage(session, parsed.data.pageId);
  if (!page) return { error: 'not_found' };
  const space = await findSpaceById(session, page.spaceId);

  try {
    await deletePage({
      workspaceId: session.workspace.id,
      pageId: parsed.data.pageId,
      actor: { type: 'user', id: session.userId },
      overrideClaims: canManageSpace(session, page.spaceId),
    });
  } catch (error) {
    return toFormState(error);
  }

  revalidateWiki();
  redirect(space ? `${spaceHref(space.key)}?deleted=1` : '/');
}

export interface MovePageFormState {
  error?: string;
  /** Which of the things a move is refused for this one was, so the form can say it in the reader's language. */
  reason?: 'claims' | 'paths' | 'designated' | 'archived';
  /** Who holds the subtree, the paths already taken, or the roles the page still plays. */
  names?: string[];
}

/**
 * Moves a page and its subtree into another space.
 *
 * Both ends go through the guarded lookups: a page the person cannot see is not
 * found, and neither is a target they cannot see — which is what keeps somebody
 * outside a restricted space from putting pages into it, or learning that it is
 * there from the way the refusal reads.
 */
export async function movePageAction(
  _prevState: MovePageFormState,
  formData: FormData,
): Promise<MovePageFormState> {
  const session = await requireWriter();
  if (!session) return { error: 'forbidden' };

  const parsed = z
    .object({
      pageId: z.uuid(),
      spaceKey: z.string().trim().min(1).max(20),
      parentId: z.uuid().optional(),
    })
    .safeParse({
      pageId: formData.get('pageId'),
      spaceKey: formData.get('spaceKey'),
      parentId: formString(formData, 'parentId'),
    });
  if (!parsed.success) return { error: 'validation' };

  if (!mayDelete(session)) return { error: 'forbidden' };

  const page = await findPage(session, parsed.data.pageId);
  if (!page) return { error: 'not_found' };
  const target = await findSpaceByKey(session, parsed.data.spaceKey);
  if (!target) return { error: 'not_found' };

  let moved;
  try {
    moved = await movePageToSpace({
      workspaceId: session.workspace.id,
      pageId: page.id,
      actor: { type: 'user', id: session.userId },
      targetSpaceId: target.id,
      parentId: parsed.data.parentId ?? null,
    });
  } catch (error) {
    if (isPageServiceError(error) && error.code === 'conflict') {
      return { error: 'conflict', ...moveRefusal(error.details) };
    }
    const state = toFormState(error);
    return { error: state.error };
  }

  revalidateWiki();
  redirect(spacePageHref(target.key, moved.page.id));
}

function moveRefusal(details: Record<string, unknown> | undefined): Pick<MovePageFormState, 'reason' | 'names'> {
  const list = (value: unknown): Record<string, unknown>[] =>
    Array.isArray(value) ? value.filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null) : [];
  const text = (value: unknown): string[] => (typeof value === 'string' ? [value] : []);

  if (Array.isArray(details?.claims)) {
    return { reason: 'claims', names: [...new Set(list(details.claims).flatMap((claim) => text(claim.held_by)))] };
  }
  if (Array.isArray(details?.paths)) {
    return { reason: 'paths', names: details.paths.flatMap(text) };
  }
  if (Array.isArray(details?.designated)) {
    return { reason: 'designated', names: list(details.designated).flatMap((entry) => text(entry.role)) };
  }
  return { reason: 'archived' };
}

export async function linkPageAction(
  _prevState: PageFormState,
  formData: FormData,
): Promise<PageFormState> {
  const session = await requireWriter();
  if (!session) return { error: 'forbidden' };

  const parsed = z
    .object({ pageId: z.uuid(), linkedPageId: z.uuid().optional() })
    .safeParse({
      pageId: formData.get('pageId'),
      linkedPageId: formString(formData, 'linkedPageId'),
    });
  if (!parsed.success) return { error: 'validation' };
  if (!(await canViewPage(session, parsed.data.pageId))) return { error: 'not_found' };
  if (parsed.data.linkedPageId && !(await canViewPage(session, parsed.data.linkedPageId))) {
    return { error: 'not_found' };
  }

  try {
    await linkPages({
      workspaceId: session.workspace.id,
      pageId: parsed.data.pageId,
      linkedPageId: parsed.data.linkedPageId ?? null,
      actor: { type: 'user', id: session.userId },
    });
  } catch (error) {
    return toFormState(error);
  }

  revalidateWiki();
  return {};
}

/**
 * Renders the editor preview.
 *
 * It goes through the same server-side pipeline as the page view and the HTML
 * export instead of a second renderer in the browser, so what the preview
 * shows is what gets stored and exported — and the sanitiser cannot be skipped
 * by rendering a different way.
 */
export async function renderPreviewAction(markdown: string): Promise<string> {
  const session = await getWriterSession();
  if (!session) return '';
  if (typeof markdown !== 'string' || markdown.length > PAGE_BODY_MAX_LENGTH) return '';
  return renderMarkdown(markdown, await renderLabels(), undefined, issueLinker(readTrackers(session.workspace)), await mentionLinker(session.workspace.id));
}

