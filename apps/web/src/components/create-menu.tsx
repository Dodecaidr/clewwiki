'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';

import { Icon } from '@/components/icons';
import { DetailsMenu } from '@/components/ui/details-menu';
import { menuDivider, menuHeading, menuItem, menuPanel } from '@/components/ui/menu';
import {
  newSpaceDiscussionHref,
  newSpacePageHref,
  newSpaceSkillHref,
  spaceImportHref,
} from '@/lib/spaces/urls';
import { cn } from '@/lib/utils';

export interface MenuSpace {
  key: string;
  name: string;
  icon: string | null;
}

/** The key of the space an address belongs to, if it belongs to one. */
export function spaceKeyOf(pathname: string | null): string | null {
  const match = /^\/spaces\/([^/]+)/.exec(pathname ?? '');
  return match?.[1] && match[1] !== 'new' ? decodeURIComponent(match[1]).toUpperCase() : null;
}

/**
 * One place to start something new. Inside a space it offers what can be made
 * there; elsewhere it asks which space the page is for. Only spaces the reader
 * may write to are passed in.
 */
export function CreateMenu({ spaces, canCreateSpace }: { spaces: MenuSpace[]; canCreateSpace: boolean }) {
  const t = useTranslations('nav');
  const key = spaceKeyOf(usePathname());
  const here = spaces.find((space) => space.key === key) ?? null;
  if (spaces.length === 0 && !canCreateSpace) return null;

  return (
    <DetailsMenu className="relative shrink-0">
      <summary
        aria-label={t('create')}
        className="flex h-10 cursor-pointer list-none items-center gap-2 whitespace-nowrap border border-white px-3.5 font-semibold hover:bg-white hover:text-[#0a0a0a] max-sm:size-11 max-sm:justify-center max-sm:px-0"
      >
        <Icon name="plus" />
        <span className="hidden @min-[40rem]:inline">{t('create')}</span>
      </summary>
      <div className={cn(menuPanel, 'right-0 w-64')}>
        {here ? (
          <>
            <p className={cn(menuHeading, 'truncate')}>{here.name}</p>
            <Link href={newSpacePageHref(here.key)} className={menuItem}>
              {t('createPage')}
            </Link>
            <Link href={newSpaceDiscussionHref(here.key)} className={menuItem}>
              {t('createDiscussion')}
            </Link>
            <Link href={newSpaceSkillHref(here.key)} className={menuItem}>
              {t('createSkill')}
            </Link>
            <Link href={spaceImportHref(here.key)} className={menuItem}>
              {t('createImport')}
            </Link>
          </>
        ) : spaces.length > 0 ? (
          <>
            <p className={menuHeading}>{t('createPageIn')}</p>
            {spaces.map((space) => (
              <Link key={space.key} href={newSpacePageHref(space.key)} className={menuItem}>
                {space.icon ? <span aria-hidden>{space.icon}</span> : null}
                <span className="truncate">{space.name}</span>
              </Link>
            ))}
          </>
        ) : null}
        {canCreateSpace ? (
          <>
            {spaces.length > 0 ? <div className={menuDivider} /> : null}
            <Link href="/spaces/new" className={menuItem}>
              {t('createSpace')}
            </Link>
          </>
        ) : null}
      </div>
    </DetailsMenu>
  );
}
