'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { z } from 'zod';

import {
  STREAM_STATES,
  cancelRelease,
  createRelease,
  createStream,
  ensureDocsPage,
  getRelease,
  getStream,
  reopenRelease,
  shipRelease,
  syncStreams,
  updateRelease,
  updateStream,
} from '@/lib/development/service';
import { PageServiceError } from '@/lib/pages/errors';
import { canManageSpace } from '@/lib/roles';
import { getWriterSession } from '@/lib/session';
import { spaceDevelopmentHref, spaceReleaseHref, spaceStreamHref } from '@/lib/spaces/urls';
import { findSpaceByKey } from '@/lib/spaces/visibility';

export interface DevelopmentFormState {
  error?: string;
  message?: string;
  details?: string[];
}

const text = (formData: FormData, name: string): string => {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
};

async function context(formData: FormData) {
  const session = await getWriterSession();
  if (!session) return null;
  const space = await findSpaceByKey(session, text(formData, 'spaceKey'));
  if (!space) return null;
  return { session, space, actor: { type: 'user' as const, id: session.userId } };
}

async function failure(error: unknown): Promise<DevelopmentFormState> {
  if (error instanceof PageServiceError) {
    const missing = (error.details?.missing as string[] | undefined) ?? undefined;
    const t = await getTranslations('development');
    const key = `refused_${error.details?.reason}`;
    return { error: error.code, message: t.has(key) ? t(key) : error.message, details: missing };
  }
  console.error('[development] action failed', error);
  return { error: 'generic' };
}

export async function syncStreamsAction(_previous: DevelopmentFormState, formData: FormData): Promise<DevelopmentFormState> {
  const ctx = await context(formData);
  if (!ctx) return { error: 'forbidden' };
  try {
    const result = await syncStreams(ctx.session.workspace.id, ctx.space.id, ctx.actor);
    const t = await getTranslations('development');
    revalidatePath(spaceDevelopmentHref(ctx.space.key));
    return {
      message: t('syncDone', {
        created: result.created.length,
        merged: result.merged.length,
        gone: result.gone.length,
        skipped: result.skippedHistory,
      }),
    };
  } catch (error) {
    return failure(error);
  }
}

export async function createStreamAction(_previous: DevelopmentFormState, formData: FormData): Promise<DevelopmentFormState> {
  const ctx = await context(formData);
  if (!ctx) return { error: 'forbidden' };
  let id: string;
  try {
    const stream = await createStream(ctx.session.workspace.id, ctx.space.id, ctx.actor, {
      title: text(formData, 'title'),
      ref: text(formData, 'branch') || null,
      state: 'planned',
      goal: text(formData, 'goal'),
      releaseId: text(formData, 'releaseId') || null,
    });
    id = stream.id;
  } catch (error) {
    return failure(error);
  }
  redirect(spaceStreamHref(ctx.space.key, id));
}

export async function createReleaseAction(_previous: DevelopmentFormState, formData: FormData): Promise<DevelopmentFormState> {
  const ctx = await context(formData);
  if (!ctx) return { error: 'forbidden' };
  let id: string;
  try {
    const release = await createRelease(ctx.session.workspace.id, ctx.space.id, ctx.actor, {
      name: text(formData, 'name'),
      dueOn: text(formData, 'dueOn') || null,
    });
    id = release.id;
  } catch (error) {
    return failure(error);
  }
  redirect(spaceReleaseHref(ctx.space.key, id));
}

/** The release a form names, if it is in the space the form is for. */
async function releaseContext(formData: FormData) {
  const ctx = await context(formData);
  const id = z.uuid().safeParse(text(formData, 'releaseId'));
  if (!ctx || !id.success) return null;
  const release = await getRelease(ctx.session.workspace.id, id.data);
  return release && release.spaceId === ctx.space.id ? { ...ctx, release } : null;
}

/** The stream a form names, on the same terms. */
async function streamContext(formData: FormData) {
  const ctx = await context(formData);
  const id = z.uuid().safeParse(text(formData, 'streamId'));
  if (!ctx || !id.success) return null;
  const stream = await getStream(ctx.session.workspace.id, id.data);
  return stream && stream.spaceId === ctx.space.id ? { ...ctx, stream } : null;
}

export async function shipReleaseAction(_previous: DevelopmentFormState, formData: FormData): Promise<DevelopmentFormState> {
  const ctx = await releaseContext(formData);
  if (!ctx) return { error: 'forbidden' };
  const force = text(formData, 'force') === 'yes';
  const reason = text(formData, 'reason').trim();
  if (force && reason === '') {
    const t = await getTranslations('development');
    return { error: 'validation', message: t('refused_reason_needed') };
  }
  try {
    await shipRelease(ctx.session.workspace.id, ctx.release.id, ctx.actor, {
      force,
      reason,
      carryTo: text(formData, 'carryTo') || null,
    });
  } catch (error) {
    return failure(error);
  }
  revalidatePath(spaceDevelopmentHref(ctx.space.key), 'layout');
  return {};
}

export async function updateReleaseAction(_previous: DevelopmentFormState, formData: FormData): Promise<DevelopmentFormState> {
  const ctx = await releaseContext(formData);
  if (!ctx) return { error: 'forbidden' };
  try {
    await updateRelease(ctx.session.workspace.id, ctx.release.id, ctx.actor, {
      name: formData.has('name') ? text(formData, 'name') : undefined,
      dueOn: formData.has('dueOn') ? text(formData, 'dueOn') || null : undefined,
      notes: formData.has('notes') ? text(formData, 'notes').replace(/\r\n/g, '\n') : undefined,
    });
  } catch (error) {
    return failure(error);
  }
  revalidatePath(spaceDevelopmentHref(ctx.space.key), 'layout');
  return { message: 'saved' };
}

/** Undoing what people were told, or calling a release off: for whoever runs the space. */
export async function decideReleaseAction(_previous: DevelopmentFormState, formData: FormData): Promise<DevelopmentFormState> {
  const ctx = await releaseContext(formData);
  if (!ctx || !canManageSpace(ctx.session, ctx.space.id)) return { error: 'forbidden' };
  const workspaceId = ctx.session.workspace.id;
  try {
    const decision = text(formData, 'decision');
    if (decision === 'reopen') await reopenRelease(workspaceId, ctx.release.id, ctx.actor, text(formData, 'reason'));
    else if (decision === 'cancel') await cancelRelease(workspaceId, ctx.release.id, ctx.actor, true);
    else if (decision === 'restore') await cancelRelease(workspaceId, ctx.release.id, ctx.actor, false);
    else return { error: 'validation' };
  } catch (error) {
    return failure(error);
  }
  revalidatePath(spaceDevelopmentHref(ctx.space.key), 'layout');
  return {};
}

const updateSchema = z.object({
  title: z.string().optional(),
  branch: z.string().optional(),
  state: z.enum(STREAM_STATES).optional(),
  goal: z.string().optional(),
  issueKeys: z.string().optional(),
  releaseId: z.string().optional(),
});

export async function updateStreamAction(_previous: DevelopmentFormState, formData: FormData): Promise<DevelopmentFormState> {
  const ctx = await streamContext(formData);
  if (!ctx) return { error: 'forbidden' };
  const field = (name: string) => (formData.has(name) ? text(formData, name) : undefined);
  const parsed = updateSchema.safeParse({
    title: field('title'),
    branch: field('branch'),
    state: field('state') || undefined,
    goal: field('goal'),
    issueKeys: field('issueKeys'),
    releaseId: field('releaseId'),
  });
  if (!parsed.success) return { error: 'validation', message: parsed.error.issues[0]?.message };
  try {
    await updateStream(ctx.session.workspace.id, ctx.stream.id, ctx.actor, {
      title: parsed.data.title,
      ref: parsed.data.branch === undefined ? undefined : parsed.data.branch || null,
      state: parsed.data.state,
      goal: parsed.data.goal,
      issueKeys: parsed.data.issueKeys === undefined ? undefined : parsed.data.issueKeys.split(/[\s,;]+/).filter(Boolean),
      releaseId: parsed.data.releaseId === undefined ? undefined : parsed.data.releaseId || null,
    });
  } catch (error) {
    return failure(error);
  }
  revalidatePath(spaceDevelopmentHref(ctx.space.key), 'layout');
  return { message: 'saved' };
}

export async function ensureDocsPageAction(_previous: DevelopmentFormState, formData: FormData): Promise<DevelopmentFormState> {
  const ctx = await streamContext(formData);
  if (!ctx) return { error: 'forbidden' };
  const t = await getTranslations('development');
  try {
    await ensureDocsPage(ctx.session.workspace.id, ctx.stream.id, ctx.actor, {
      rootTitle: t('docsRootTitle'),
      rootBody: t('docsRootBody'),
      pageTitle: (name) => t('docsPageTitle', { name }),
      pageBody: (goal) => t('docsPageBody', { goal }),
    });
  } catch (error) {
    return failure(error);
  }
  revalidatePath(spaceStreamHref(ctx.space.key, ctx.stream.id));
  revalidatePath('/', 'layout');
  return {};
}
