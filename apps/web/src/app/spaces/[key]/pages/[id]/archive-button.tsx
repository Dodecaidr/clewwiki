'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';

import { Ask } from '@/components/ask';
import { menuItem } from '@/components/ui/menu';

/** Puts the page away with everything below it. Undone from the same page, so it asks once. */
export function ArchivePageButton({ pageId, title, below }: { pageId: string; title: string; below: number }) {
  const t = useTranslations('putAway');
  const router = useRouter();
  return (
    <Ask
      triggerClass={menuItem}
      label={t('archive')}
      title={t('archiveAsk', { title, below })}
      description={t('archiveWhat')}
      confirm={t('archive')}
      onConfirm={async () => {
        const ok = await fetch(`/api/v1/pages/${pageId}/archive`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        }).then(
          (response) => response.ok,
          () => false,
        );
        if (ok) router.refresh();
        return ok ? null : t('claimed');
      }}
    />
  );
}
