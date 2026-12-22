'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';

import { spaceFilesHref } from '@/lib/spaces/urls';
import { cn } from '@/lib/utils';

/** The left column of «Files»: everything, what is on pages, and the folders. */
export function FolderNav({
  spaceKey,
  folders,
}: {
  spaceKey: string;
  folders: Array<{ folder: string; count: number }>;
}) {
  const t = useTranslations('files');
  const params = useSearchParams();
  const onList = /\/files\/?$/.test(usePathname() ?? '');
  const folder = onList ? params.get('folder') : null;
  const onPages = onList && params.get('in') === 'pages';
  const loose = folders.find((entry) => entry.folder === '');
  const row = (active: boolean) =>
    cn(
      'flex min-w-0 items-center gap-2 rounded-(--radius-base) px-2 py-1 text-sm hover:bg-secondary max-lg:min-h-11',
      active ? 'bg-secondary font-medium text-foreground' : 'text-muted-foreground',
    );

  return (
    <nav aria-label={t('foldersLabel')} className="grid gap-3">
      <div className="grid gap-0.5">
        <Link
          href={spaceFilesHref(spaceKey)}
          aria-current={onList && folder === null && !onPages ? 'page' : undefined}
          className={row(onList && folder === null && !onPages)}
        >
          {t('all')}
        </Link>
        <Link
          href={spaceFilesHref(spaceKey, { pages: true })}
          aria-current={onPages ? 'page' : undefined}
          className={row(onPages)}
        >
          {t('onPages')}
        </Link>
      </div>
      <div className="grid gap-0.5 border-t border-border pt-3">
        <h2 className="px-2 pb-1 text-xs font-medium text-muted-foreground">{t('folders')}</h2>
        {[{ folder: '', count: loose?.count ?? 0 }, ...folders.filter((entry) => entry.folder !== '')].map((entry) => {
          const parts = entry.folder.split('/');
          const active = folder !== null && folder.toLowerCase() === entry.folder.toLowerCase();
          return (
            <Link
              key={entry.folder}
              href={spaceFilesHref(spaceKey, { folder: entry.folder })}
              aria-current={active ? 'page' : undefined}
              title={entry.folder || undefined}
              style={{ paddingLeft: `${0.5 + Math.min(parts.length - 1, 5) * 0.75}rem` }}
              className={row(active)}
            >
              <span className="min-w-0 flex-1 truncate">{entry.folder === '' ? t('noFolder') : parts.at(-1)}</span>
              {entry.count > 0 ? <span className="text-xs tabular-nums">{entry.count}</span> : null}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
