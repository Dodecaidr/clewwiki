'use client';

import { useTranslations } from 'next-intl';

import { deleteUnsavedTextAction } from './unsaved-actions';
import { ConfirmAction } from '@/components/confirm-action';

export function DeleteUnsavedButton({ pageId, textId }: { pageId: string; textId: string }) {
  const t = useTranslations('editor');
  return (
    <ConfirmAction
      action={deleteUnsavedTextAction}
      fields={{ pageId, textId }}
      label={t('unsavedDelete')}
      title={t('unsavedDeleteTitle')}
      description={t('unsavedDeleteText')}
      destructive
      problem={(state) => (state.error ? t('errorGeneric') : null)}
    />
  );
}
