'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';

import { NewFolder } from './folders';
import { Icon } from '@/components/icons';
import { spaceFilesHref } from '@/lib/spaces/urls';
import { cn } from '@/lib/utils';

/** The left column of «Files»: the folders from the top down, then the two flat lists. */
export function FolderNav({
  spaceKey,
  folders,
  canCreate,
}: {
  spaceKey: string;
  folders: Array<{ folder: string; total: number }>;
  canCreate: boolean;
}) {
  const t = useTranslations('files');
  const params = useSearchParams();
  const onList = /\/files\/?$/.test(usePathname() ?? '');
  const list = onList ? params.get('in') : null;
  const folder = onList && list === null ? (params.get('folder') ?? '') : null;
  const row = (active: boolean) =>
    cn(
      'flex min-h-9 min-w-0 items-center gap-2 px-2 py-1 text-sm leading-tight focus-visible:-outline-offset-2 max-lg:min-h-11',
      active ? 'bg-foreground font-semibold text-background' : 'hover:bg-secondary',
    );

  const top = folders.find((entry) => entry.folder === '') ?? { folder: '', total: 0 };

  return (
    <nav aria-label={t('foldersLabel')} className="grid gap-3">
      <div className="grid">
        <div className="mb-2 flex min-h-10 items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-muted-foreground">{t('folders')}</h2>
          {canCreate ? <NewFolder spaceKey={spaceKey} parent={folder ?? ''} compact /> : null}
        </div>
        {[top, ...folders.filter((entry) => entry.folder !== '')].map((entry) => {
          const parts = entry.folder === '' ? [] : entry.folder.split('/');
          const active = folder !== null && folder.toLowerCase() === entry.folder.toLowerCase();
          return (
            <Link
              key={entry.folder}
              href={spaceFilesHref(spaceKey, { folder: entry.folder })}
              aria-current={active ? 'page' : undefined}
              title={entry.folder || undefined}
              style={{ paddingLeft: `${0.5 + Math.min(parts.length, 6) * 1}rem` }}
              className={row(active)}
            >
              <Icon name="folder" />
              <span className="line-clamp-2 min-w-0 flex-1 [overflow-wrap:anywhere]">{parts.at(-1) ?? t('title')}</span>
              {entry.total > 0 ? <span className="tabular-nums">{entry.total}</span> : null}
            </Link>
          );
        })}
      </div>
      <div className="grid border-t border-border pt-3">
        {[
          { label: t('all'), value: 'all', href: spaceFilesHref(spaceKey, { all: true }) },
          { label: t('onPages'), value: 'pages', href: spaceFilesHref(spaceKey, { pages: true }) },
        ].map((entry) => (
          <Link
            key={entry.value}
            href={entry.href}
            aria-current={list === entry.value ? 'page' : undefined}
            className={row(list === entry.value)}
          >
            {entry.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
