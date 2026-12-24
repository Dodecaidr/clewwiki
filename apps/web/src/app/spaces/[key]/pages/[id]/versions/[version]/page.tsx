import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { RestoreVersion } from './restore-version';
import { PageHead } from '@/components/page-head';
import { PageBody } from '@/components/page-body';
import { Who } from '@/components/who';
import { loginHref } from '@/lib/login-href';
import { getWhen } from '@/lib/when';
import { renderLabels } from '@/lib/pages/render-labels';
import { renderMarkdown } from '@/lib/pages/markdown';
import { getRevision } from '@/lib/pages/service';
import { listRangeAuthors } from '@/lib/reviews/service';
import { canWriteSpace } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';
import { spaceHref, spacePageChangesHref, spacePageHistoryHref, spacePageHref, spacePageVersionHref } from '@/lib/spaces/urls';
import { findPage, findSpaceByKey } from '@/lib/spaces/visibility';
import { assertSameWorkspace } from '@/lib/workspace';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ key: string; id: string; version: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const link = 'tlink';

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
  const [t, ts, when, authors, html] = await Promise.all([
    getTranslations('reviews'),
    getTranslations('spaces'),
    getWhen(),
    listRangeAuthors(session.workspace.id, page.id, version - 1, version),
    renderLabels().then((labels) => renderMarkdown(revision.body, labels)),
  ]);
  const author = authors[0];

  return (
    <article>
      <PageHead
        title={revision.title}
        size="h1m"
        crumbsLabel={ts('breadcrumbLabel')}
        crumbs={[
          { label: space.name, href: spaceHref(space.key) },
          { label: page.title, href: spacePageHref(space.key, page.id) },
          { label: t('historyLink'), href: spacePageHistoryHref(space.key, page.id) },
          { label: t('versionTitle', { version }) },
        ]}
        actions={
          !current && canWriteSpace(session, space.id) ? (
            <RestoreVersion pageId={page.id} version={version} current={page.version} />
          ) : null
        }
        lead={revision.summary || undefined}
      >
        <div className="band mt-6 flex flex-wrap items-center gap-x-6 gap-y-2">
          <span>{current ? t('versionIsCurrent') : t('versionOf', { version, current: page.version })}</span>
          {current ? null : (
            <Link href={spacePageChangesHref(space.key, page.id, { from: version, to: page.version })} className={link}>
              {t('compareWithCurrent')}
            </Link>
          )}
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
        </div>
        <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          {author ? (
            <Who type={author.type} id={author.id} name={author.label}>
              {when(revision.createdAt)}
            </Who>
          ) : (
            <span>{when(revision.createdAt)}</span>
          )}
          {revision.path ? <span className="font-mono [overflow-wrap:anywhere]">{revision.path}</span> : null}
        </p>
        {revision.note ? <p className="mt-2">{revision.note}</p> : null}
      </PageHead>
      <PageBody html={html} />
    </article>
  );
}
