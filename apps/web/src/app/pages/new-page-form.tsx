'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useState, useSyncExternalStore } from 'react';

import { PageForm } from './page-form';
import type { PageFormProps } from './page-form';
import { Alert } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { draftsKey, dropDraft, parseDrafts } from '@/lib/pages/drafts';
import type { PageDraft } from '@/lib/pages/drafts';
import { randomId } from '@/lib/random-id';
import { formatDateTime } from '@/lib/utils';

const listeners = new Set<() => void>();
function subscribe(changed: () => void): () => void {
  listeners.add(changed);
  window.addEventListener('storage', changed);
  return () => {
    listeners.delete(changed);
    window.removeEventListener('storage', changed);
  };
}

/** The form for a new page, with the pages left unfinished in this browser above it. */
export function NewPageForm({ userId, ...props }: Omit<PageFormProps, 'mode' | 'draft'> & { userId: string }) {
  const t = useTranslations('editor');
  const format = useFormatter();
  const key = draftsKey(userId, props.spaceKey);
  const raw = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return window.localStorage.getItem(key);
      } catch {
        return null; // Storage switched off: the form works without drafts.
      }
    },
    () => null,
  );
  const [opened, setOpened] = useState<PageDraft | null>(null);
  const [freshId] = useState(() => randomId());
  // What was there when the form opened. Another tab's draft being typed right
  // now is not something to offer.
  const [since] = useState(() => Date.now());
  const id = opened?.id ?? freshId;
  const left = parseDrafts(raw).filter((draft) => draft.id !== id && draft.savedAt < since);
  const parentIds = new Set(props.parents.map((parent) => parent.id));

  return (
    <div className="grid gap-5">
      {left.length > 0 ? (
        <Alert className="grid gap-3">
          <p className="font-medium">{t('draftsTitle', { count: left.length })}</p>
          <ul className="grid gap-2">
            {left.map((draft) => (
              <li key={draft.id} className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {draft.title.trim() || t('draftUntitled')} · {formatDateTime(format, new Date(draft.savedAt))}
                </span>
                <span className="flex gap-2">
                  <Button type="button" size="sm" variant="outline" className="max-lg:h-11" onClick={() => setOpened(draft)}>
                    {t('draftContinue')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="max-lg:h-11"
                    onClick={() => {
                      dropDraft(window.localStorage, key, draft.id);
                      for (const listener of listeners) listener();
                    }}
                  >
                    {t('draftDelete')}
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </Alert>
      ) : null}
      <PageForm
        {...props}
        key={id}
        mode="create"
        draft={{ id, storageKey: key }}
        initial={
          opened
            ? {
                title: opened.title,
                segment: opened.segment,
                // The page it was to go under may be gone by now.
                parentId: parentIds.has(opened.parentId) ? opened.parentId : '',
                kind: opened.kind,
                summary: opened.summary,
                body: opened.body,
              }
            : props.initial
        }
      />
    </div>
  );
}
