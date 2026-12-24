'use client';

import { useTranslations } from 'next-intl';

import { forceReleaseClaimAction } from '../pages/claim-actions';
import { ConfirmAction } from '@/components/confirm-action';

/** Takes a page away from whoever is writing it, after saying what that does to them. */
export function ForceReleaseButton({ claimId, title, holder }: { claimId: string; title: string; holder: string }) {
  const t = useTranslations('presence');
  const tc = useTranslations('common');
  return (
    <ConfirmAction
      action={forceReleaseClaimAction}
      fields={{ claimId }}
      label={t('forceRelease')}
      accessibleLabel={`${t('forceRelease')}: ${title}`}
      title={t('forceReleaseAsk', { title })}
      description={t('forceReleaseWhat', { name: holder })}
      destructive
      problem={(state) => (state.error ? tc('failed') : null)}
    />
  );
}
