'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { menuItem } from '@/components/ui/menu';

/** Puts the page away with everything below it. Undone from the same page, so it asks once. */
export function ArchivePageButton({ pageId }: { pageId: string }) {
  const t = useTranslations('putAway');
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <>
      <button
        type="button"
        disabled={pending}
        className={menuItem}
        onClick={() => {
          if (!window.confirm(t('archiveConfirm'))) return;
          setPending(true);
          fetch(`/api/v1/pages/${pageId}/archive`, { method: 'POST', headers: { 'Content-Type': 'application/json' } })
            .then((response) => response.ok, () => false)
            .then((ok) => {
              setPending(false);
              setFailed(!ok);
              if (ok) router.refresh();
            });
        }}
      >
        {t('archive')}
      </button>
      {failed ? (
        <p role="alert" className="px-2 pb-1 text-xs text-destructive">
          {t('claimed')}
        </p>
      ) : null}
    </>
  );
}
