'use server';

import { revalidatePath } from 'next/cache';
import { getLocale } from 'next-intl/server';

import { canManageSpace } from '@/lib/roles';
import { getWriterSession } from '@/lib/session';
import type { SessionContext } from '@/lib/session';
import { findSpaceByKey } from '@/lib/spaces/visibility';
import { spaceSettingsHref } from '@/lib/spaces/urls';
import { WebhookError, removeWebhook, saveWebhook, testWebhook } from '@/lib/webhooks/service';
import type { WebhookErrorCode } from '@/lib/webhooks/service';

export interface WebhookFormState {
  error?: WebhookErrorCode | 'forbidden' | 'generic';
  detail?: string;
  /** Shown once, after an address is saved. */
  secret?: string;
  done?: 'saved' | 'tested' | 'removed';
}

/** Whoever runs the space, checked again here: a form post does not come through the page. */
async function managed(formData: FormData): Promise<{ session: SessionContext; space: { id: string; key: string } } | null> {
  const session = await getWriterSession();
  const key = formData.get('spaceKey');
  if (!session || typeof key !== 'string') return null;
  const space = await findSpaceByKey(session, key);
  return space && canManageSpace(session, space.id) ? { session, space } : null;
}

export async function webhookAction(_previous: WebhookFormState, formData: FormData): Promise<WebhookFormState> {
  const who = await managed(formData);
  if (!who) return { error: 'forbidden' };
  const scope = { workspaceId: who.session.workspace.id, spaceId: who.space.id, userId: who.session.userId };
  try {
    switch (formData.get('do')) {
      case 'test':
        await testWebhook(scope.spaceId, scope.userId);
        return { done: 'tested' };
      case 'remove':
        await removeWebhook(scope);
        revalidatePath(spaceSettingsHref(who.space.key));
        return { done: 'removed' };
      case 'save': {
        const url = formData.get('url');
        const { secret } = await saveWebhook({
          ...scope,
          url: typeof url === 'string' ? url : '',
          topics: formData.getAll('topics').filter((topic): topic is string => typeof topic === 'string'),
          locale: await getLocale(),
        });
        revalidatePath(spaceSettingsHref(who.space.key));
        return { done: 'saved', ...(secret === null ? {} : { secret }) };
      }
      default:
        return { error: 'generic' };
    }
  } catch (error) {
    if (error instanceof WebhookError) return { error: error.code, detail: error.detail };
    console.error('[webhook] the setting could not be changed', error);
    return { error: 'generic' };
  }
}
