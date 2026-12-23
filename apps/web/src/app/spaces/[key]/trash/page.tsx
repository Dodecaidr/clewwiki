import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { Breadcrumbs } from '@/components/breadcrumbs';
import { PutAwayActions } from '@/components/put-away-actions';
import { loginHref } from '@/lib/login-href';
import { listTrash, MAX_PUT_AWAY } from '@/lib/pages/places';
import { canWriteSpace } from '@/lib/roles';
import { mayPurge } from '@/lib/trash';
import { getSessionContext } from '@/lib/session';
import { spaceHref } from '@/lib/spaces/urls';
import { findSpaceByKey } from '@/lib/spaces/visibility';
import { mayRestore } from '@/lib/trash';
import { formatDateTime } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('putAway'))('trashTitle') };
}

export default async function SpaceTrashPage({ params }: { params: Promise<{ key: string }> }) {
  const session = await getSessionContext();
  if (!session) redirect(await loginHref());
  const space = await findSpaceByKey(session, (await params).key);
  if (!space) notFound();
  const canWrite = space.archivedAt === null && canWriteSpace(session, space.id);
  if (!canWriteSpace(session, space.id)) redirect(spaceHref(space.key));
  const canPurge = mayPurge(session, space.id);

  const t = await getTranslations('putAway');
  const ts = await getTranslations('spaces');
  const format = await getFormatter();
  const entries = await listTrash(session.workspace.id, space.id);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <header className="grid gap-3 border-b border-border pb-5">
        <Breadcrumbs
          label={ts('breadcrumbLabel')}
          items={[{ label: space.name, href: spaceHref(space.key) }, { label: t('trashTitle') }]}
        />
        <h1 className="text-2xl font-semibold tracking-tight">{t('trashTitle')}</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">{t(canPurge ? 'trashIntroAdmin' : 'trashIntro')}</p>
      </header>
      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('trashEmpty')}</p>
      ) : (
        <ul className="grid gap-0 text-sm">
          {entries.map((entry) => (
            <li
              key={entry.id}
              className="flex flex-col gap-2 border-b border-border py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6"
            >
              <div className="grid min-w-0 gap-0.5">
                <span className="font-medium break-words">{entry.title}</span>
                <span className="break-words text-xs text-muted-foreground">
                  {entry.kind === 'page' ? entry.place : entry.place === '' ? t('file') : t('fileFrom', { place: entry.place })}
                  {entry.pagesBelow > 0 ? ` · ${t('pagesBelow', { count: entry.pagesBelow })}` : ''}
                </span>
                <span className="text-xs text-muted-foreground">
                  {entry.by
                    ? t('deletedBy', { name: entry.by.label, at: formatDateTime(format, entry.at) ?? '—' })
                    : t('deletedAt', { at: formatDateTime(format, entry.at) ?? '—' })}
                </span>
              </div>
              <PutAwayActions
                kind={entry.kind}
                id={entry.id}
                title={entry.title}
                from="trash"
                canRestore={
                  canWrite &&
                  mayRestore(session, {
                    spaceId: space.id,
                    deletedByType: entry.by?.type ?? null,
                    deletedById: entry.by?.id ?? null,
                  })
                }
                canPurge={canPurge}
              />
            </li>
          ))}
        </ul>
      )}
      {entries.length === MAX_PUT_AWAY ? <p className="text-xs text-muted-foreground">{t('more', { count: MAX_PUT_AWAY })}</p> : null}
    </div>
  );
}
