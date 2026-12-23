'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';

import { NewFolder } from './folders';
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
      'flex min-w-0 items-center gap-2 rounded-(--radius-base) px-2 py-1 text-sm hover:bg-secondary max-lg:min-h-11',
      active ? 'bg-secondary font-medium text-foreground' : 'text-muted-foreground',
    );

  const top = folders.find((entry) => entry.folder === '') ?? { folder: '', total: 0 };

  return (
    <nav aria-label={t('foldersLabel')} className="grid gap-3">
      <div className="grid gap-0.5">
        <div className="flex min-h-7 items-center justify-between gap-2 pl-2">
          <h2 className="text-xs font-medium text-muted-foreground">{t('folders')}</h2>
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
              style={{ paddingLeft: `${0.5 + Math.min(parts.length, 6) * 0.75}rem` }}
              className={row(active)}
            >
              <span className="min-w-0 flex-1 truncate">{parts.at(-1) ?? t('title')}</span>
              {entry.total > 0 ? <span className="text-xs tabular-nums">{entry.total}</span> : null}
            </Link>
          );
        })}
      </div>
      <div className="grid gap-0.5 border-t border-border pt-3">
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
