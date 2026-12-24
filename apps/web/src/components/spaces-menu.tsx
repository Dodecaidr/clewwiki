'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { spaceKeyOf } from '@/components/create-menu';
import type { MenuSpace } from '@/components/create-menu';
import { Icon } from '@/components/icons';
import { DetailsMenu } from '@/components/ui/details-menu';
import { menuDivider, menuItem, menuPanel } from '@/components/ui/menu';
import { foldTitle } from '@/lib/pages/tree-view';
import { spaceHref } from '@/lib/spaces/urls';
import { cn } from '@/lib/utils';

/** Few enough spaces are read at a glance; more of them get a filter. */
const FILTER_FROM = 8;

export function SpacesMenu({ spaces }: { spaces: MenuSpace[] }) {
  const t = useTranslations('nav');
  const current = spaceKeyOf(usePathname());
  const [query, setQuery] = useState('');
  const wanted = foldTitle(query);
  const shown = wanted === '' ? spaces : spaces.filter((space) => foldTitle(`${space.name} ${space.key}`).includes(wanted));

  return (
    <DetailsMenu className="relative shrink-0">
      <summary className="flex h-11 cursor-pointer list-none items-center gap-1.5 whitespace-nowrap underline-offset-4 hover:underline">
        {t('spaces')} <Icon name="down" className="size-3.5" />
      </summary>
      <div className={cn(menuPanel, 'left-0 w-72')}>
        {spaces.length >= FILTER_FROM ? (
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label={t('filterSpaces')}
            placeholder={t('filterSpaces')}
            className="field m-2 min-h-11 px-3"
          />
        ) : null}
        {shown.map((space) => (
          <Link
            key={space.key}
            href={spaceHref(space.key)}
            aria-current={space.key === current ? 'true' : undefined}
            className={cn(menuItem, space.key === current && 'bg-secondary font-semibold')}
          >
            {space.icon ? <span aria-hidden>{space.icon}</span> : null}
            <span className="truncate">{space.name}</span>
            <span className="ml-auto font-mono text-sm text-muted-foreground">{space.key}</span>
          </Link>
        ))}
        {shown.length === 0 ? <p className="px-4 py-2 text-muted-foreground">{t('noSpaces')}</p> : null}
        <div className={menuDivider} />
        <Link href="/" className={menuItem}>
          {t('allSpaces')}
        </Link>
      </div>
    </DetailsMenu>
  );
}
