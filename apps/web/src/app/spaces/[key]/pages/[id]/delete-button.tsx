'use client';

import { useTranslations } from 'next-intl';

import { deletePageAction } from '@/app/pages/actions';
import { ConfirmAction } from '@/components/confirm-action';
import { menuItem } from '@/components/ui/menu';
import { cn } from '@/lib/utils';

/** Deletion is a form post, behind a question that says how many pages go. */
export function DeletePageButton({
  pageId,
  title,
  below,
  linkedFrom,
}: {
  pageId: string;
  title: string;
  below: number;
  /** The titles of pages outside the deletion whose links it breaks. */
  linkedFrom: string[];
}) {
  const t = useTranslations('pages');
  const tc = useTranslations('common');
  const shown = linkedFrom.slice(0, 3).map((name) => t('quoted', { name })).join(', ');
  const names = linkedFrom.length > 3 ? t('deleteLinkedMore', { names: shown, count: linkedFrom.length - 3 }) : shown;
  return (
    <ConfirmAction
      action={deletePageAction}
      fields={{ pageId }}
      triggerClass={cn(menuItem, 'text-destructive')}
      label={t('delete')}
      title={t('deleteAsk', { title, below })}
      description={
        linkedFrom.length > 0
          ? `${t('deleteLinked', { count: linkedFrom.length, names })} ${t('deleteWhat', { below })}`
          : t('deleteWhat', { below })
      }
      confirm={t('deleteYes', { count: below + 1 })}
      destructive
      problem={(state) => (state.error ? (state.message ?? tc('failed')) : null)}
    />
  );
}
