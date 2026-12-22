'use client';

import { useActionState } from 'react';

import { deletePageAction } from '@/app/pages/actions';
import type { PageFormState } from '@/app/pages/actions';
import { menuItem } from '@/components/ui/menu';
import { cn } from '@/lib/utils';

const initialState: PageFormState = {};

/**
 * Deletion is a form post, not a link: a GET that removes a page would be
 * followed by any link prefetcher or crawler that saw it.
 */
export function DeletePageButton({
  pageId,
  label,
  confirm,
}: {
  pageId: string;
  label: string;
  confirm: string;
}) {
  const [state, action, pending] = useActionState(deletePageAction, initialState);

  return (
    <form
      className="grid gap-1"
      action={action}
      onSubmit={(event) => {
        if (!window.confirm(confirm)) {
          event.preventDefault();
        }
      }}
    >
      <input type="hidden" name="pageId" value={pageId} />
      <button type="submit" disabled={pending} className={cn(menuItem, 'text-destructive disabled:opacity-60')}>
        {label}
      </button>
      {state.error && state.message ? (
        <p role="alert" className="px-2 pb-1 text-xs text-destructive">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
