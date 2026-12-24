import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { PageHead } from '@/components/page-head';
import { Section } from '@/components/ui/section';
import { mentionLinker } from '@/lib/mentions/service';
import { PageBody } from '@/components/page-body';
import { buttonVariants } from '@/components/ui/button';
import { loginHref } from '@/lib/login-href';
import { getStream, listReleases, listStreamProblems } from '@/lib/development/service';
import { renderMarkdown } from '@/lib/pages/markdown';
import { renderLabels } from '@/lib/pages/render-labels';
import { canWriteSpace } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';
import { issueLinker, readTrackers } from '@/lib/trackers/settings';
import { spaceDevelopmentHref, spaceDiscussionHref, spaceDiscussionsHref, spaceHref, spacePageHref } from '@/lib/spaces/urls';
import { findPage, findSpaceByKey } from '@/lib/spaces/visibility';
import { cn } from '@/lib/utils';
import { getWhen } from '@/lib/when';

import { DocsPageButton, StreamEditForm } from '../forms';
import { buildRows } from '../rows';
import { StreamFacts } from '../stream-row';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('development');
  return { title: t('title') };
}

/**
 * One line of development: where its branch stands, what it is for, its
 * issues, the problems being worked out for it, and its documentation — where
 * the decisions of those problems are written.
 */
export default async function StreamPage({ params }: { params: Promise<{ key: string; streamId: string }> }) {
  const session = await getSessionContext();
  if (!session) redirect(await loginHref());
  const { key, streamId } = await params;
  const space = await findSpaceByKey(session, key);
  if (!space || !/^[0-9a-f-]{36}$/i.test(streamId)) notFound();
  const stream = await getStream(session.workspace.id, streamId);
  if (!stream || stream.spaceId !== space.id) notFound();

  const t = await getTranslations('development');
  const when = await getWhen();
  const [releases, problems, docsPage] = await Promise.all([
    listReleases(session.workspace.id, space.id),
    listStreamProblems(session.workspace.id, stream.id),
    stream.docsPageId ? findPage(session, stream.docsPageId) : Promise.resolve(null),
  ]);
  const openCount = problems.filter((problem) => problem.status === 'open').length;
  const { rows, labels } = await buildRows(session.workspace, space.key, [stream], releases, new Map([[stream.id, openCount]]));
  const row = rows.get(stream.id);
  const goalHtml =
    stream.goal.trim() === ''
      ? ''
      : await renderMarkdown(stream.goal, await renderLabels(), undefined, issueLinker(readTrackers(session.workspace)), await mentionLinker(session.workspace.id));
  const writer = canWriteSpace(session, space.id) && space.archivedAt === null;
  const docs = docsPage && docsPage.deletedAt === null ? docsPage : null;

  return (
    <div>
      <PageHead
        title={stream.title}
        crumbsLabel={t('title')}
        crumbs={[
          { label: space.name, href: spaceHref(space.key) },
          { label: t('title'), href: `${spaceDevelopmentHref(space.key)}?tab=streams` },
          { label: stream.title },
        ]}
        actions={
          writer ? (
            <Link href={`${spaceDiscussionsHref(space.key)}/new?stream=${stream.id}`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              {t('openProblem')}
            </Link>
          ) : null
        }
      >
        {row ? (
          <div className="mt-6 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            {row.ref && row.ref !== row.title ? <span className="font-mono text-sm [overflow-wrap:anywhere]">{row.ref}</span> : null}
            <StreamFacts row={row} labels={labels} />
            {row.releaseName ? <span>→ {row.releaseName}</span> : null}
            {row.issues.map(({ key: issueKey, url, issue }) => (
              <a key={issueKey} href={url ?? undefined} rel="noopener noreferrer" className={cn('font-mono text-sm', url && 'tlink')}>
                {issueKey}
                {issue?.status ? ` · ${issue.status}` : ''}
              </a>
            ))}
          </div>
        ) : null}
        {stream.branch?.subject ? (
          <p className="mt-2 text-sm text-muted-foreground">
            {t('lastCommitSubject')}: <span className="font-mono">{stream.branch.subject}</span>
          </p>
        ) : null}
      </PageHead>

      <Section title={t('goal')} titleId="stream-goal-title">
        {goalHtml ? <PageBody html={goalHtml} /> : <p className="text-muted-foreground">{t('noGoal')}</p>}
      </Section>

      <Section title={t('problemsHeading', { count: openCount })} titleId="stream-problems" note={<p>{t('problemsIntro')}</p>}>
        {problems.length === 0 ? (
          <p className="text-muted-foreground">{t('noProblems')}</p>
        ) : (
          <ul className="rows">
            {problems.map((problem) => (
              <li key={problem.id} className="row">
                <div className="grid min-w-0 gap-1">
                  <Link href={spaceDiscussionHref(space.key, problem.id)} className="row-title cover">
                    {problem.title}
                  </Link>
                  <span className="text-sm text-muted-foreground">
                    {problem.status === 'open' ? t('problemOpen') : t('problemResolved')}
                    {problem.decisionPageId ? (
                      <>
                        ,{' '}
                        <Link href={spacePageHref(space.key, problem.decisionPageId)} className="tlink above">
                          {t('decision')}
                        </Link>
                      </>
                    ) : null}
                  </span>
                </div>
                <span className="shrink-0 text-sm text-muted-foreground">
                  {problem.openedByLabel}, {when(problem.lastActivityAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={t('docsHeading')} titleId="stream-docs">
        {docs ? (
          <Link href={spacePageHref(space.key, docs.id)} className="row-title tlink">
            {docs.title}
          </Link>
        ) : (
          <div className="grid justify-items-start gap-4">
            <p className="text-muted-foreground">{t('noDocs')}</p>
            {writer ? <DocsPageButton spaceKey={space.key} streamId={stream.id} /> : null}
          </div>
        )}
      </Section>

      {writer ? (
        <Section title={t('editHeading')} titleId="stream-edit">
          <StreamEditForm
            spaceKey={space.key}
            stream={{
              id: stream.id,
              title: stream.title,
              ref: stream.ref,
              state: stream.state,
              goal: stream.goal,
              issueKeys: stream.issueKeys,
              releaseId: stream.releaseId,
            }}
            releases={releases
              .filter((release) => (release.state === 'planned' && release.cancelledAt === null) || release.id === stream.releaseId)
              .map((release) => ({ id: release.id, name: release.name }))}
          />
        </Section>
      ) : null}
    </div>
  );
}
