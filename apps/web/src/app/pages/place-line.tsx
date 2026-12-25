'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';

import type { PageFormParent } from './page-form';
import { anchorTo, FloatingPanel } from '@/components/editor/floating-panel';
import type { Anchor } from '@/components/editor/floating-panel';
import { MenuLine } from '@/components/editor/menu-row';
import { spaceHref, spacePageHref } from '@/lib/spaces/urls';
import { cn } from '@/lib/utils';

const MAX_SHOWN = 50;

/** Where the page is, or will be once it is published, and the way to put it elsewhere. */
export function PlaceLine({
  spaceKey,
  spaceName,
  parents,
  parentId,
  published,
  moveHref,
  locked,
  onChange,
}: {
  spaceKey: string;
  spaceName: string;
  parents: PageFormParent[];
  parentId: string;
  /** False for a page that does not exist yet. */
  published: boolean;
  /** Where the page is taken to another space. */
  moveHref?: string;
  locked: boolean;
  onChange: (parentId: string) => void;
}) {
  const t = useTranslations('editor');
  const id = useId();
  const change = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const wayTo = (page: PageFormParent) => parents.filter((parent) => page.path.startsWith(`${parent.path}/`));
  const above = parents.find((parent) => parent.id === parentId);
  const crumbs = [
    { title: spaceName, href: spaceHref(spaceKey) },
    ...(above ? [...wayTo(above), above] : []).map((page) => ({ title: page.title, href: spacePageHref(spaceKey, page.id) })),
  ];

  const wanted = query.trim().toLocaleLowerCase();
  const rows = [
    ...(above && wanted === '' ? [{ id: above.id, title: above.title, about: t('placeHere') }] : []),
    ...(wanted === '' ? [{ id: '', title: t('placeTop'), about: above ? t('placeTopAbout', { space: spaceName }) : t('placeHere') }] : []),
    ...parents
      .filter((parent) => (wanted === '' ? parent.id !== parentId : parent.title.toLocaleLowerCase().includes(wanted)))
      .map((parent) => ({ id: parent.id, title: parent.title, about: [spaceName, ...wayTo(parent).map((page) => page.title)].join(' / ') })),
  ].slice(0, MAX_SHOWN);

  const close = () => {
    setAnchor(null);
    setQuery('');
    setActive(0);
  };
  const choose = (next: string) => {
    if (next !== parentId) onChange(next);
    close();
    change.current?.focus({ preventScroll: true });
  };

  return (
    <div className="text-sm text-muted-foreground">
      <span>{t('placeInside')} </span>
      {crumbs.map((crumb, index) => (
        <span key={crumb.href}>
          {index > 0 ? ' / ' : null}
          <Link href={crumb.href} className="tlink hover:text-foreground">
            {crumb.title}
          </Link>
        </span>
      ))}
      <button
        ref={change}
        type="button"
        disabled={locked}
        aria-haspopup="dialog"
        aria-expanded={anchor !== null}
        onClick={(event) => {
          const next = anchorTo(event.currentTarget.parentElement);
          setAnchor(() => next);
        }}
        className="ml-1 min-h-8 cursor-pointer px-2 font-semibold text-foreground hover:underline disabled:opacity-45 max-sm:min-h-11"
      >
        {t('placeChange')}
      </button>
      {anchor ? (
        <FloatingPanel anchor={anchor} label={t('placeTitle')} width={420} onClose={close}>
          <div className="px-4 pt-3.5 pb-2.5">
            <label htmlFor={`${id}-find`} className="mb-2 block text-sm font-semibold">
              {t('placeTitle')}
            </label>
            <input
              id={`${id}-find`}
              data-first
              value={query}
              placeholder={t('placeFind')}
              autoComplete="off"
              role="combobox"
              aria-expanded={rows.length > 0}
              aria-controls={`${id}-list`}
              aria-activedescendant={rows.length > 0 ? `${id}-${active}` : undefined}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || rows.length === 0) return;
                if (event.key === 'Enter') {
                  event.preventDefault();
                  choose(rows[active]!.id);
                } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault();
                  const next = (active + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
                  setActive(next);
                  document.getElementById(`${id}-${next}`)?.scrollIntoView({ block: 'nearest' });
                }
              }}
              className="field h-11 w-full px-3 text-base"
            />
          </div>
          <div id={`${id}-list`} role="listbox" aria-label={t('placeTitle')} className="max-h-72 overflow-y-auto">
            {rows.map((row, index) => (
              <div
                key={row.id}
                id={`${id}-${index}`}
                role="option"
                aria-selected={index === active}
                onMouseMove={() => setActive(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(row.id)}
                className={cn('cursor-pointer px-4 py-1.5 leading-tight max-sm:py-2.5', index === active && 'bg-secondary shadow-[inset_3px_0_0_var(--color-foreground)]')}
              >
                <span className="block [overflow-wrap:anywhere]">{row.title}</span>
                <span className="block text-sm text-muted-foreground">{row.about}</span>
              </div>
            ))}
          </div>
          {rows.length === 0 ? <p className="px-4 pb-2 text-sm text-muted-foreground">{t('placeNone')}</p> : null}
          {published ? <p className="px-4 py-3 text-sm text-muted-foreground">{t('placeNote')}</p> : null}
          {moveHref ? (
            <>
              <MenuLine />
              <Link href={moveHref} className="flex min-h-11 items-center px-4 pb-1 underline underline-offset-4">
                {t('placeOtherSpace')}
              </Link>
            </>
          ) : null}
        </FloatingPanel>
      ) : null}
    </div>
  );
}
