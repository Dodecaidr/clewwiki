'use client';

import { isUnspaced } from '@clewwiki/content/scripts';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';

import { isAllowedLinkTarget, readLinkInput, toAddress } from './commands';
import { EditorIcon } from './editor-icons';
import type { EditorIconName } from './editor-icons';
import { FloatingPanel } from './floating-panel';
import type { Anchor } from './floating-panel';
import { MenuGroup, rowClass } from './menu-row';
import { Button } from '@/components/ui/button';
import { spacePageHref } from '@/lib/spaces/urls';
import { cn } from '@/lib/utils';

interface PageHit {
  page_id: string;
  title: string;
  path: string;
  space: { key: string; name: string };
}

/** Where a page made from a link goes. */
export interface NewPagePlace {
  spaceKey: string;
  parentId: string | null;
  kind: 'technical' | 'human';
}

type Row = { icon: EditorIconName; name: string; about: string } & (
  | { kind: 'page' | 'text'; hit: PageHit }
  | { kind: 'site'; href: string }
  | { kind: 'create' }
);

/** Every word that was typed begins a word of the title, or is anywhere in it where words have no spaces. */
function inTitle(title: string, query: string): boolean {
  if (isUnspaced(query)) return title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
  const words = title.toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u);
  return query.toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).every((part) => words.some((word) => word.startsWith(part)));
}

const MAX_HITS = 6;
const SEARCH_DELAY_MS = 200;
const field = 'field h-11 w-full px-3 text-base';

/**
 * Where a link goes: a page found by its title, a page made on the spot, or an
 * address outside. One field takes them all, and Enter takes the line that is
 * marked and nothing else.
 */
export function LinkPanel({
  anchor,
  initialHref,
  place,
  onClose,
  onSave,
}: {
  anchor: Anchor;
  initialHref: string;
  /** Absent where a new page has nowhere to go. */
  place?: NewPagePlace;
  /** `typed` is what was in the field. */
  onClose: (typed: string) => void;
  /** `title` is the text to insert when nothing was selected. */
  onSave: (href: string, title?: string) => void;
}) {
  const t = useTranslations('editor');
  const id = useId();
  const [value, setValue] = useState(initialHref);
  const [found, setFound] = useState<{ query: string; hits: PageHit[] | null } | null>(null);
  /** The line somebody went to; until then, the one that fits best. */
  const [moved, setActive] = useState<number | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const text = value.trim();
  const input = readLinkInput(text);
  const query = input === 'address' ? '' : text;
  const spaceKey = place?.spaceKey;

  useEffect(() => {
    if (query === '') return;
    const stop = new AbortController();
    const timer = setTimeout(() => {
      const search = async (where: string): Promise<PageHit[]> => {
        const response = await fetch(`/api/v1/search?limit=${MAX_HITS}${where}&q=${encodeURIComponent(query)}`, { signal: stop.signal });
        if (!response.ok) throw new Error(String(response.status));
        return ((await response.json()) as { results: PageHit[] }).results;
      };
      // A link mostly leads to a neighbour: the pages of this space come first.
      Promise.all([spaceKey ? search(`&space=${encodeURIComponent(spaceKey)}`) : [], search('')])
        .then(([near, all]) => {
          const known = new Set(near.map((hit) => hit.page_id));
          setFound({ query, hits: [...near, ...all.filter((hit) => !known.has(hit.page_id))].slice(0, MAX_HITS) });
          setActive(null);
        })
        .catch(() => {
          if (!stop.signal.aborted) setFound({ query, hits: null });
        });
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [query, spaceKey]);

  const settled = query === '' || found?.query === query;
  const address = text === '' || input === 'words' ? null : toAddress(text);
  const invalid = address !== null && !isAllowedLinkTarget(address);
  const hits = query === '' ? [] : (found?.hits ?? []);
  const rows: Row[] = [
    ...(address !== null && !invalid
      ? [{ kind: 'site' as const, icon: 'link' as const, name: address, about: t(/^[/#]/.test(address) ? 'linkHere' : 'linkSite'), href: address }]
      : []),
    ...(['page', 'text'] as const).flatMap((kind) =>
      hits
        .filter((hit) => inTitle(hit.title, query) === (kind === 'page'))
        .map((hit) => ({ kind, icon: 'file' as const, name: hit.title, about: `${hit.space.name}, ${hit.path}`, hit })),
    ),
    ...(place && input === 'words' && text !== '' ? [{ kind: 'create' as const, icon: 'page' as const, name: t('linkCreateNamed', { title: text }), about: t('linkCreateAbout') }] : []),
  ];

  // A page that only mentions the words is not what was asked for: Enter does not take it.
  const best = rows.findIndex((row) => row.kind !== 'text');
  const active = moved ?? best;

  const choose = (row: Row) => {
    if (row.kind === 'page' || row.kind === 'text') onSave(spacePageHref(row.hit.space.key, row.hit.page_id), row.hit.title);
    else if (row.kind === 'site') onSave(row.href);
    else setNaming(text);
  };

  const create = async () => {
    const title = naming?.trim() ?? '';
    if (!place || title === '' || creating) return;
    setCreating(true);
    setFailed(null);
    try {
      const response = await fetch('/api/v1/pages', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ space: place.spaceKey, title, kind: place.kind, parent_id: place.parentId }),
      });
      if (!response.ok) throw new Error(String(response.status));
      const page = (await response.json()) as { page_id: string; title: string };
      onSave(spacePageHref(place.spaceKey, page.page_id), page.title);
    } catch {
      setFailed(t('linkCreateFailed'));
      setCreating(false);
    }
  };

  if (naming !== null) {
    return (
      <FloatingPanel key="name" anchor={anchor} label={t('linkCreate')} width={440} onClose={() => onClose(naming)}>
        <div className="grid gap-3 p-4">
          <label className="grid gap-2 text-sm font-semibold">
            {t('linkNewTitle')}
            <input
              data-first
              className={cn(field, 'font-normal')}
              value={naming}
              maxLength={300}
              autoComplete="off"
              onChange={(event) => setNaming(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                event.preventDefault();
                void create();
              }}
            />
          </label>
          <p className="text-sm text-muted-foreground">{t('linkCreateNote')}</p>
          {failed ? (
            <p role="alert" className="text-sm text-destructive">
              {failed}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={naming.trim() === '' || creating} onClick={() => void create()}>
              {t('linkCreateDo')}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setNaming(null)}>
              {t('linkBack')}
            </Button>
          </div>
        </div>
      </FloatingPanel>
    );
  }

  return (
    <FloatingPanel anchor={anchor} label={t('link')} width={440} onClose={() => onClose(text)}>
      <div className="px-4 pt-3.5 pb-2">
        <label htmlFor={`${id}-field`} className="mb-2 block text-sm font-semibold">
          {t('linkField')}
        </label>
        <input
          id={`${id}-field`}
          data-first
          value={value}
          autoComplete="off"
          spellCheck={false}
          role="combobox"
          aria-expanded={rows.length > 0}
          aria-controls={`${id}-list`}
          aria-invalid={invalid}
          aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
          onFocus={(event) => event.target.select()}
          onChange={(event) => {
            setValue(event.target.value);
            setActive(null);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Enter') {
              event.preventDefault();
              const row = rows[active];
              // Until the pages are found, only an address is there to be taken.
              if (row && (settled || row.kind === 'site')) choose(row);
              else if (text === '' && initialHref !== '') onSave('');
            } else if (rows.length > 0 && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
              event.preventDefault();
              const next = active < 0 ? (event.key === 'ArrowDown' ? 0 : rows.length - 1) : (active + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
              setActive(next);
              document.getElementById(`${id}-${next}`)?.scrollIntoView({ block: 'nearest' });
            }
          }}
          className={field}
        />
        <p role="status" className={cn('pt-2 text-sm empty:hidden', invalid ? 'text-destructive' : 'text-muted-foreground')}>
          {invalid
            ? t('linkInvalid')
            : text === ''
              ? t('linkHint')
              : query !== '' && settled && hits.length === 0
                ? t(found?.hits === null ? 'linkSearchFailed' : 'linkNoPages')
                : null}
        </p>
      </div>
      <div id={`${id}-list`} role="listbox" className={rows.at(-1)?.kind === 'create' || rows.length === 0 ? undefined : 'pb-1.5'} aria-label={t('linkFound')}>
        {rows.map((row, index) => {
          const group = { page: t('linkPages'), text: t('linkInText'), site: t('linkSites'), create: null }[row.kind];
          return (
            <div
              key={row.kind === 'page' || row.kind === 'text' ? row.hit.page_id : row.kind}
              role="presentation"
              // Always in sight, however many pages were found.
              className={row.kind === 'create' ? 'sticky bottom-0 bg-background pb-1.5' : undefined}
            >
              {group && row.kind !== rows[index - 1]?.kind ? <MenuGroup>{group}</MenuGroup> : null}
              {row.kind === 'create' && index > 0 ? <hr className="mb-1.5 border-border" /> : null}
              <div
                id={`${id}-${index}`}
                role="option"
                aria-selected={index === active}
                className={cn(rowClass, 'min-h-11', index === active && 'bg-secondary shadow-[inset_3px_0_0_var(--color-foreground)]')}
                onMouseMove={() => setActive(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(row)}
              >
                <EditorIcon name={row.icon} />
                <span className="min-w-0">
                  <span className="block [overflow-wrap:anywhere]">{row.name}</span>
                  <span className="block truncate text-sm text-muted-foreground">{row.about}</span>
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </FloatingPanel>
  );
}
