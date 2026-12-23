'use client';

import { useTranslations } from 'next-intl';

import { restoreSkillAction } from '@/app/spaces/skill-actions';
import { ConfirmAction } from '@/components/confirm-action';

export function RestoreSkillButton({ spaceKey, slug, number }: { spaceKey: string; slug: string; number: number }) {
  const t = useTranslations('skills');
  return (
    <ConfirmAction
      action={restoreSkillAction}
      fields={{ spaceKey, slug, number: String(number) }}
      label={t('revisionRestore')}
      title={t('revisionRestoreTitle', { number })}
      description={t('revisionRestoreText')}
      variant="primary"
      problem={(state) => (state.error ? (state.message ?? t('errorGeneric')) : null)}
    />
  );
}
