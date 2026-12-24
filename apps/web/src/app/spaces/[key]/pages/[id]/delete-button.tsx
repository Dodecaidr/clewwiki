'use client';

import { useTranslations } from 'next-intl';

import { deletePageAction } from '@/app/pages/actions';
import { ConfirmAction } from '@/components/confirm-action';
import { menuItem } from '@/components/ui/menu';
import { cn } from '@/lib/utils';

/** Deletion is a form post, behind a question that says how many pages go. */
export function DeletePageButton({ pageId, title, below }: { pageId: string; title: string; below: number }) {
  const t = useTranslations('pages');
  const tc = useTranslations('common');
  return (
    <ConfirmAction
      action={deletePageAction}
      fields={{ pageId }}
      triggerClass={cn(menuItem, 'text-destructive')}
      label={t('delete')}
      title={t('deleteAsk', { title, below })}
      description={t('deleteWhat', { below })}
      confirm={t('deleteYes', { count: below + 1 })}
      destructive
      problem={(state) => (state.error ? (state.message ?? tc('failed')) : null)}
    />
  );
}
