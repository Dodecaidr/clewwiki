import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { Breadcrumbs } from '@/components/breadcrumbs';
import { PutAwayActions } from '@/components/put-away-actions';
import { loginHref } from '@/lib/login-href';
import { listArchivedPages, MAX_PUT_AWAY } from '@/lib/pages/places';
import { canWriteSpace } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';
import { spaceHref, spacePageHref } from '@/lib/spaces/urls';
import { findSpaceByKey } from '@/lib/spaces/visibility';

import { formatDateTime } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('putAway'))('archiveTitle') };
}

export default async function SpaceArchivePage({ params }: { params: Promise<{ key: string }> }) {
  const session = await getSessionContext();
  if (!session) redirect(await loginHref());
  const space = await findSpaceByKey(session, (await params).key);
  if (!space) notFound();
  const canWrite = space.archivedAt === null && canWriteSpace(session, space.id);


  const t = await getTranslations('putAway');
  const ts = await getTranslations('spaces');
  const format = await getFormatter();
  const entries = await listArchivedPages(session.workspace.id, space.id);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <header className="grid gap-3 border-b border-border pb-5">
        <Breadcrumbs
          label={ts('breadcrumbLabel')}
          items={[{ label: space.name, href: spaceHref(space.key) }, { label: t('archiveTitle') }]}
        />
        <h1 className="text-2xl font-semibold tracking-tight">{t('archiveTitle')}</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">{t('archiveIntro')}</p>
      </header>
      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('archiveEmpty')}</p>
      ) : (
        <ul className="grid gap-0 text-sm">
          {entries.map((entry) => (
            <li
              key={entry.id}
              className="flex flex-col gap-2 border-b border-border py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6"
            >
              <div className="grid min-w-0 gap-0.5">
                <Link href={spacePageHref(space.key, entry.id)} className="font-medium break-words underline-offset-2 hover:underline">
                  {entry.title}
                </Link>
                <span className="break-words text-xs text-muted-foreground">
                  {entry.place}
                  {entry.pagesBelow > 0 ? ` · ${t('pagesBelow', { count: entry.pagesBelow })}` : ''}
                </span>
                <span className="text-xs text-muted-foreground">
                  {t('archivedAt', { at: formatDateTime(format, entry.at) ?? '—' })}
                </span>
              </div>
              <PutAwayActions
                kind={entry.kind}
                id={entry.id}
                title={entry.title}
                from="archive"
                canRestore={canWrite}
              />
            </li>
          ))}
        </ul>
      )}
      {entries.length === MAX_PUT_AWAY ? <p className="text-xs text-muted-foreground">{t('more', { count: MAX_PUT_AWAY })}</p> : null}
    </div>
  );
}
