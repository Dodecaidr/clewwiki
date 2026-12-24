'use client';

import { useTranslations } from 'next-intl';

import { deleteSkillAction } from '@/app/spaces/skill-actions';
import { ConfirmAction } from '@/components/confirm-action';

export function DeleteSkillButton({ spaceKey, slug }: { spaceKey: string; slug: string }) {
  const t = useTranslations('skills');
  return (
    <ConfirmAction
      action={deleteSkillAction}
      fields={{ spaceKey, slug }}
      label={t('delete')}
      title={t('deleteAsk', { slug })}
      description={t('deleteWhat')}
      destructive
      problem={(state) => (state.error ? (state.message ?? t('errorGeneric')) : null)}
    />
  );
}
