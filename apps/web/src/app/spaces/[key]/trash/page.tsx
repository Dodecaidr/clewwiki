import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { PageHead } from '@/components/page-head';
import { PutAwayActions } from '@/components/put-away-actions';
import { PutAwayNotice } from '@/components/put-away-notice';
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
    <div>
      <PageHead title={t('trashTitle')} crumbsLabel={ts('breadcrumbLabel')} crumbs={[{ label: space.name, href: spaceHref(space.key) }, { label: t('trashTitle') }]} lead={t(canPurge ? 'trashIntroAdmin' : 'trashIntro')} />
      <PutAwayNotice />
      {entries.length === 0 ? (
        <p className="text-muted-foreground">{t('trashEmpty')}</p>
      ) : (
        <ul className="rows">
          {entries.map((entry) => (
            <li
              key={entry.id}
              className="row"
            >
              <div className="grid min-w-0 gap-1">
                <span className="row-title">{entry.title}</span>
                <span className="break-words text-sm text-muted-foreground">
                  {entry.kind === 'page' ? entry.place : entry.place === '' ? t('file') : t('fileFrom', { place: entry.place })}
                  {entry.pagesBelow > 0 ? ` ${t('pagesBelow', { count: entry.pagesBelow })}` : ''}
                </span>
                <span className="text-sm text-muted-foreground">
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
      {entries.length === MAX_PUT_AWAY ? <p className="mt-4 text-sm text-muted-foreground">{t('more', { count: MAX_PUT_AWAY })}</p> : null}
    </div>
  );
}
