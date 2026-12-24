'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';

import { confirmPageAction } from '@/app/spaces/review-actions';
import { closeMenu } from '@/components/confirm-action';
import { Button } from '@/components/ui/button';

/** "Still right", said by a person who read the page. */
export function ConfirmPageButton({
  pageId,
  version,
  title,
  menuClass,
}: {
  pageId: string;
  version: number;
  title: string;
  /** For an entry of a menu rather than a button. */
  menuClass?: string;
}) {
  const t = useTranslations('oldPages');
  const [state, action, pending] = useActionState(confirmPageAction, {});
  const problem = state.error ? t(state.error === 'stale_base' ? 'errorChanged' : 'error') : null;
  return (
    <form action={action} className={menuClass ? undefined : 'grid shrink-0 justify-items-end gap-1'}>
      <input type="hidden" name="pageId" value={pageId} />
      <input type="hidden" name="version" value={version} />
      {menuClass ? (
        <button type="submit" className={menuClass} disabled={pending} onClick={(event) => {
          const entry = event.currentTarget;
          // After the form has been sent with it.
          setTimeout(() => closeMenu(entry));
        }}>
          {t('confirm')}
        </button>
      ) : (
        <Button type="submit" variant="outline" size="sm" disabled={pending} aria-label={t('confirmOf', { title })}>
          {t('confirmShort')}
        </Button>
      )}
      <span role="status" className="text-sm text-destructive">
        {problem}
      </span>
    </form>
  );
}
