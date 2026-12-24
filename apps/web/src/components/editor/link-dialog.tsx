'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';

import { isAllowedLinkTarget, readLinkInput } from './commands';
import { EditorDialog } from './editor-dialog';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { spacePageHref } from '@/lib/spaces/urls';
import { cn } from '@/lib/utils';

interface PageHit {
  page_id: string;
  title: string;
  path: string;
  space: { key: string; name: string };
}

const SEARCH_DELAY_MS = 200;

/**
 * Where a link goes: a page found by its title, or an address.
 *
 * One field takes both. Words are looked up among the pages the reader can see;
 * anything that reads as an address is used as it is.
 */
export function LinkDialog({
  initialHref,
  onCancel,
  onSave,
}: {
  initialHref: string;
  onCancel: () => void;
  /** `title` is the text to insert when nothing was selected. */
  onSave: (href: string, title?: string) => void;
}) {
  const t = useTranslations('editor');
  const listId = useId();
  const [value, setValue] = useState(initialHref);
  const [found, setFound] = useState<{ query: string; hits: PageHit[] | null } | null>(null);
  const [active, setActive] = useState(0);

  const text = value.trim();
  const input = text === initialHref.trim() ? 'address' : readLinkInput(text);
  const valid = input !== 'address' || text === '' || isAllowedLinkTarget(text);
  const query = input === 'address' ? '' : text;

  useEffect(() => {
    if (query === '') return;
    const stop = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/v1/search?limit=8&q=${encodeURIComponent(query)}`, { signal: stop.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error(String(response.status));
          const body = (await response.json()) as { results: PageHit[] };
          setFound({ query, hits: body.results });
          setActive(0);
        })
        .catch(() => {
          if (!stop.signal.aborted) setFound({ query, hits: null });
        });
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [query]);

  // Results of an earlier query stay on screen until the next ones come, but
  // Enter does not pick from them.
  const hits = query === '' ? [] : (found?.hits ?? []);
  const settled = found?.query === query;
  const ready = text !== '' && valid && (input === 'address' || (settled && (hits.length > 0 || input === 'either')));

  const choose = (hit: PageHit) => onSave(spacePageHref(hit.space.key, hit.page_id), hit.title);
  const submit = () => {
    if (!ready) return;
    const hit = hits[active];
    if (hit) choose(hit);
    else onSave(text);
  };

  return (
    <EditorDialog
      open
      onClose={onCancel}
      title={t('linkTitle')}
      footer={
        <>
          {initialHref ? (
            <Button variant="ghost" size="sm" onClick={() => onSave('')}>
              {t('linkRemove')}
            </Button>
          ) : null}
          <Button variant="outline" size="sm" onClick={onCancel}>
            {t('dialogCancel')}
          </Button>
          <Button size="sm" disabled={!ready} onClick={submit}>
            {t('linkApply')}
          </Button>
        </>
      }
    >
      <Field label={t('linkUrl')} htmlFor="link-href" hint={valid ? t('linkHint') : undefined}>
        <Input
          id="link-href"
          value={value}
          autoFocus
          autoComplete="off"
          role="combobox"
          aria-expanded={hits.length > 0}
          aria-controls={listId}
          aria-activedescendant={hits.length > 0 ? `${listId}-${active}` : undefined}
          aria-invalid={!valid}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              submit();
            } else if (hits.length > 0 && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
              event.preventDefault();
              const step = event.key === 'ArrowDown' ? 1 : -1;
              setActive((active + step + hits.length) % hits.length);
            }
          }}
        />
      </Field>
      {!valid ? (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {t('linkInvalid')}
        </p>
      ) : null}
      <ul id={listId} role="listbox" aria-label={t('linkPages')} className={cn('mt-3 border-t border-foreground', hits.length === 0 && 'hidden')}>
        {hits.map((hit, index) => (
          <li
            key={hit.page_id}
            id={`${listId}-${index}`}
            role="option"
            aria-selected={index === active}
            className={cn(
              'cursor-pointer border-b border-border px-3 py-2',
              index === active ? 'bg-foreground text-background' : 'hover:bg-muted',
            )}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => choose(hit)}
          >
            <span className="block font-semibold [overflow-wrap:anywhere]">{hit.title}</span>
            <span className={cn('block truncate text-sm', index === active ? 'opacity-80' : 'text-muted-foreground')}>
              {hit.space.name}, {hit.path}
            </span>
          </li>
        ))}
      </ul>
      <p role="status" className="mt-3 text-sm text-muted-foreground empty:hidden">
        {input === 'words' && query !== '' && settled && hits.length === 0 ? t(found?.hits === null ? 'linkSearchFailed' : 'linkNoPages') : null}
      </p>
    </EditorDialog>
  );
}
