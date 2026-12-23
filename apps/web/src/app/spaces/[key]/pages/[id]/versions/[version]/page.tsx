import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { RestoreVersion } from './restore-version';
import { ActorName } from '@/components/actor-name';
import { PageBody } from '@/components/page-body';
import { Alert } from '@/components/ui/card';
import { loginHref } from '@/lib/login-href';
import { renderLabels } from '@/lib/pages/render-labels';
import { renderMarkdown } from '@/lib/pages/markdown';
import { getRevision } from '@/lib/pages/service';
import { listRangeAuthors } from '@/lib/reviews/service';
import { canWriteSpace } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';
import {
  spacePageChangesHref,
  spacePageHistoryHref,
  spacePageHref,
  spacePageVersionHref,
} from '@/lib/spaces/urls';
import { findPage, findSpaceByKey } from '@/lib/spaces/visibility';
import { formatDateTime } from '@/lib/utils';
import { assertSameWorkspace } from '@/lib/workspace';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ key: string; id: string; version: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const link = 'underline underline-offset-2';

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations('reviews');
  const { version } = await params;
  return { title: /^\d{1,9}$/.test(version) ? t('versionTitle', { version: Number(version) }) : t('historyTitle') };
}

/** One version of a page as it read then, and the way to bring it back. */
export default async function PageVersionPage({ params }: Props) {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }
  const { key, id, version: rawVersion } = await params;
  if (!UUID.test(id) || !/^[1-9]\d{0,8}$/.test(rawVersion)) notFound();
  const space = await findSpaceByKey(session, key);
  if (!space) notFound();
  const page = await findPage(session, id);
  if (!page || page.spaceId !== space.id) notFound();
  assertSameWorkspace(session.workspace.id, page.workspaceId);
  const revision = await getRevision(session.workspace.id, page.id, Number(rawVersion));
  if (!revision) notFound();

  const { version } = revision;
  const current = version === page.version;
  const [t, format, authors, html] = await Promise.all([
    getTranslations('reviews'),
    getFormatter(),
    listRangeAuthors(session.workspace.id, page.id, version - 1, version),
    renderLabels().then((labels) => renderMarkdown(revision.body, labels)),
  ]);
  const author = authors[0];

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <div className="grid gap-2">
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <Link href={spacePageHref(space.key, page.id)} className={link}>
            {page.title}
          </Link>
          <Link href={spacePageHistoryHref(space.key, page.id)} className={link}>
            {t('historyLink')}
          </Link>
          {version > 1 ? (
            <Link href={spacePageVersionHref(space.key, page.id, version - 1)} className={link}>
              {t('olderVersion')}
            </Link>
          ) : null}
          {current ? null : (
            <Link href={spacePageVersionHref(space.key, page.id, version + 1)} className={link}>
              {t('newerVersion')}
            </Link>
          )}
        </p>
        <Alert tone="info">
          <span className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span>{current ? t('versionIsCurrent') : t('versionOf', { version, current: page.version })}</span>
            {current ? null : (
              <Link href={spacePageChangesHref(space.key, page.id, { from: version, to: page.version })} className={link}>
                {t('compareWithCurrent')}
              </Link>
            )}
          </span>
        </Alert>
        {!current && canWriteSpace(session, space.id) ? (
          <RestoreVersion pageId={page.id} version={version} current={page.version} />
        ) : null}
      </div>

      <article className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <header className="grid gap-1">
          <h1 className="break-words text-2xl font-semibold tracking-tight">{revision.title}</h1>
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {author ? (
              <ActorName type={author.type} id={author.id}>
                {author.type === 'agent' ? t('byAgent', { name: author.label }) : author.label}
              </ActorName>
            ) : null}
            <span>{formatDateTime(format, revision.createdAt)}</span>
            {revision.path ? <span className="break-all font-mono">{revision.path}</span> : null}
          </p>
          {revision.note ? <p className="text-sm">{revision.note}</p> : null}
          {revision.summary ? <p className="text-sm text-muted-foreground">{revision.summary}</p> : null}
        </header>
        <PageBody html={html} />
      </article>
    </div>
  );
}
