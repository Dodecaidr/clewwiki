'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

import { spaceKeyOf } from '@/components/create-menu';
import type { MenuSpace } from '@/components/create-menu';
import { spaceHref } from '@/lib/spaces/urls';
import { cn } from '@/lib/utils';

/** Asks the space's column to open over the page. */
export const OPEN_SIDEBAR = 'clewwiki-open-sidebar';

/**
 * The ☰ of the bar. Inside a space on a narrow screen it opens the space's own
 * column, which ends with the same links; everywhere else, the menu it heads.
 */
export function MenuSummary({ label, children }: { label: string; children: ReactNode }) {
  const inSpace = spaceKeyOf(usePathname()) !== null;
  return (
    <summary
      aria-label={label}
      onClick={(event) => {
        if (!inSpace || window.matchMedia('(min-width: 64rem)').matches) return;
        event.preventDefault();
        window.dispatchEvent(new Event(OPEN_SIDEBAR));
      }}
      className="flex size-11 cursor-pointer list-none items-center justify-center"
    >
      {children}
    </summary>
  );
}

/** The product's name, or on a phone the name of the space the reader is in. */
export function HeaderName({ spaces }: { spaces: MenuSpace[] }) {
  const key = spaceKeyOf(usePathname());
  const here = spaces.find((space) => space.key === key) ?? null;
  const name = 'flex h-11 min-w-0 items-center text-lg font-bold tracking-tight';
  return (
    <>
      <Link href="/" className={cn(name, 'sm:shrink-0', here && 'hidden @min-[40rem]:flex')}>
        <span className="truncate">clewwiki</span>
      </Link>
      {here ? (
        <Link href={spaceHref(here.key)} className={cn(name, '@min-[40rem]:hidden')}>
          <span className="truncate">{here.name}</span>
        </Link>
      ) : null}
    </>
  );
}
