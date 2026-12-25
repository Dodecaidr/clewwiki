'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { PageForm } from './page-form';
import type { PageFormProps } from './page-form';
import { Button } from '@/components/ui/button';
import { draftsKey, dropDraft, parseDrafts, saveDraft } from '@/lib/pages/drafts';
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

const tell = () => {
  for (const listener of listeners) listener();
};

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
  /** Deleted a moment ago, and still to be had back. */
  const [deleted, setDeleted] = useState<PageDraft | null>(null);
  // What was there when the form opened. Another tab's draft being typed right
  // now is not something to offer.
  const [since] = useState(() => Date.now());
  /** Written here, and left for another one. */
  const [own, setOwn] = useState<string[]>([]);
  const id = opened?.id ?? freshId;
  const left = parseDrafts(raw).filter((draft) => draft.id !== id && (draft.savedAt < since || own.includes(draft.id)));
  // The form that was left has just stored what was in it.
  useEffect(tell, [id]);
  const parentIds = new Set(props.parents.map((parent) => parent.id));

  const drafts =
    left.length > 0 || deleted ? (
      <section aria-label={t('draftsTitle', { count: left.length })} className="editor-drafts">
        {left.map((draft) => (
          <div key={draft.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-3.5">
            <p className="min-w-0 flex-[1_1_16rem] [overflow-wrap:anywhere]">
              <strong>{t('draftNamed', { title: draft.title.trim() || t('draftUntitled') })}</strong>
              <span className="block text-sm text-muted-foreground">
                {formatDateTime(format, new Date(draft.savedAt))}. {t('draftWhere')}
              </span>
            </p>
            <span className="flex gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => {
                setOwn([...own, id]);
                setOpened(draft);
              }}>
                {t('draftContinue')}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  dropDraft(window.localStorage, key, draft.id);
                  setDeleted(draft);
                  tell();
                }}
              >
                {t('draftDelete')}
              </Button>
            </span>
          </div>
        ))}
        {deleted ? (
          <p role="status" className="flex flex-wrap items-center gap-x-3 py-3.5">
            {t('draftGone', { title: deleted.title.trim() || t('draftUntitled') })}
            <button
              type="button"
              className="min-h-10 cursor-pointer font-semibold underline underline-offset-4"
              onClick={() => {
                saveDraft(window.localStorage, key, deleted);
                setDeleted(null);
                tell();
              }}
            >
              {t('draftReturn')}
            </button>
          </p>
        ) : null}
      </section>
    ) : null;

  return (
      <PageForm
        {...props}
        notice={drafts}
        key={id}
        mode="create"
        draft={{ id, storageKey: key, savedAt: opened?.savedAt }}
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
  );
}
