'use client';

import { useActionState, useState } from 'react';
import { useTranslations } from 'next-intl';

import { restoreVersionAction } from '@/app/spaces/review-actions';
import type { ReviewFormState } from '@/app/spaces/review-actions';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/card';

const initialState: ReviewFormState = {};

/** Says what will happen before it does: a second press, with the reason to press it. */
export function RestoreVersion({ pageId, version, current }: { pageId: string; version: number; current: number }) {
  const t = useTranslations('reviews');
  const tc = useTranslations('common');
  const [state, action, pending] = useActionState(restoreVersionAction, initialState);
  const [asking, setAsking] = useState(false);

  if (!asking) {
    return (
      <div>
        <Button size="sm" variant="outline" onClick={() => setAsking(true)}>
          {t('restore')}
        </Button>
      </div>
    );
  }
  const known = (['stale_base', 'forbidden'] as const).find((code) => code === state.error);
  return (
    <form action={action} className="grid max-w-2xl gap-3 rounded-(--radius-base) border border-border bg-card p-4">
      <input type="hidden" name="pageId" value={pageId} />
      <input type="hidden" name="version" value={version} />
      <input type="hidden" name="current" value={current} />
      <p className="text-sm">{t('restoreHint', { version, current, next: current + 1 })}</p>
      {state.error ? (
        <Alert tone="error">
          {state.heldBy
            ? t('restoreError.held', { name: state.heldBy })
            : known ? t(`restoreError.${known}`) : (state.message ?? t('restoreError.generic'))}
        </Alert>
      ) : null}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" size="sm" disabled={pending} autoFocus>
          {pending ? tc('loading') : t('restoreConfirm')}
        </Button>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => setAsking(false)}>
          {t('restoreCancel')}
        </Button>
      </div>
    </form>
  );
}
