'use client';

import { useTranslations } from 'next-intl';

import { restoreVersionAction } from '@/app/spaces/review-actions';
import { ConfirmAction } from '@/components/confirm-action';

/** Says what will happen before it does. */
export function RestoreVersion({ pageId, version, current }: { pageId: string; version: number; current: number }) {
  const t = useTranslations('reviews');
  return (
    <ConfirmAction
      action={restoreVersionAction}
      fields={{ pageId, version: String(version), current: String(current) }}
      label={t('restore')}
      title={t('restoreAsk', { version })}
      description={t('restoreHint', { version, current, next: current + 1 })}
      confirm={t('restoreConfirm')}
      problem={(state) => {
        if (!state.error) return null;
        if (state.heldBy) return t('restoreError.held', { name: state.heldBy });
        return state.error === 'stale_base' || state.error === 'forbidden'
          ? t(`restoreError.${state.error}`)
          : (state.message ?? t('restoreError.generic'));
      }}
    />
  );
}
