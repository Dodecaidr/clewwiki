import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { PageHead } from '@/components/page-head';
import { mentionLinker } from '@/lib/mentions/service';
import { PageBody } from '@/components/page-body';
import { buttonVariants } from '@/components/ui/button';
import { Alert } from '@/components/ui/card';
import { Section } from '@/components/ui/section';
import { When } from '@/components/when';
import { Who } from '@/components/who';
import { loginHref } from '@/lib/login-href';
import { canWriteSpace } from '@/lib/roles';
import { goneLinks } from '@/lib/pages/gone-links';
import { renderMarkdown } from '@/lib/pages/markdown';
import { renderLabels } from '@/lib/pages/render-labels';
import { sectionDepth } from '@/lib/pages/sections';
import { listPages } from '@/lib/pages/service';
import { countPendingPages, resolveActors } from '@/lib/reviews/service';
import { getSessionContext } from '@/lib/session';
import {
  newSpacePageHref,
  spaceChangesHref,
  spaceImportHref,
  spacePageHref,
  spaceTrashHref,
} from '@/lib/spaces/urls';
import { findPage, findSpaceByKey } from '@/lib/spaces/visibility';
import { WatchButton } from '@/components/watch-button';
import { isWatching } from '@/lib/files/watches';
import { issueLinker, readTrackers } from '@/lib/trackers/settings';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ key: string }>; searchParams: Promise<{ deleted?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const session = await getSessionContext();
  if (!session) return { title: 'clewwiki' };
  const space = await findSpaceByKey(session, (await params).key);
  return { title: space?.name ?? 'clewwiki' };
}

/**
 * The space overview: the home page when one is chosen, otherwise the space's
 * description and what changed in it recently.
 */
export default async function SpaceOverview({ params, searchParams }: Props) {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }
  const space = await findSpaceByKey(session, (await params).key);
  if (!space) {
    notFound();
  }

  const t = await getTranslations('spaces');
  const tp = await getTranslations('pages');
  const timp = await getTranslations('imports');
  const tw = await getTranslations('watch');
  const tr = await getTranslations('reviews');
  const watchingSpace = await isWatching(
    session.workspace.id,
    { type: 'user', id: session.userId },
    { kind: 'space', id: space.id },
  );

  /**
   * Bringing documentation in is offered where a space starts, because an empty
   * space is exactly where somebody has a Confluence export and nowhere to put
   * it. Only for an account that may write, and only while the space takes
   * pages.
   */
  const canImport =
    canWriteSpace(session, space.id) && space.archivedAt === null;

  const actions = (
    <>
      {/* An empty space is where somebody has an export and nowhere to put it;
          later the space's own menu has the same link. */}
      {canImport && space.homePageId === null ? (
        <Link href={spaceImportHref(space.key)} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
          {timp('title')}
        </Link>
      ) : null}
      <WatchButton
        target={{ space: space.key }}
        watching={watchingSpace}
        labels={{ watch: tw('watchSpace'), unwatch: tw('unwatch'), hint: tw('hintSpace'), error: tw('error') }}
      />
    </>
  );

  const taway = await getTranslations('putAway');
  const notice =
    (await searchParams).deleted === '1' && canWriteSpace(session, space.id) ? (
      <Alert tone="success" className="mb-6">
        {taway('movedToTrash')}{' '}
        <Link href={spaceTrashHref(space.key)} className="tlink">
          {taway('openTrash')}
        </Link>
      </Alert>
    ) : null;

  // A home page that has since been deleted is treated as no home page.
  const home = space.homePageId ? await findPage(session, space.homePageId) : null;
  const homePage = home && home.spaceId === space.id ? home : null;

  const crumbs = { crumbsLabel: t('breadcrumbLabel'), crumbs: [{ label: t('allSpaces'), href: '/' }, { label: space.name }] };

  if (homePage) {
    const html = await renderMarkdown(
      homePage.body,
      await renderLabels(),
      undefined,
      issueLinker(readTrackers(session.workspace)),
      await mentionLinker(session.workspace.id),
      undefined,
      { depth: sectionDepth(homePage.body), bylines: new Map() },
      await goneLinks(session.workspace.id, session.spaceIds, homePage.body),
    );
    return (
      <article>
        {notice}
        <PageHead
          title={homePage.title}
          {...crumbs}
          actions={
            <>
              {actions}
              <Link href={spacePageHref(space.key, homePage.id)} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                {t('openHomePage')}
              </Link>
            </>
          }
        />
        {homePage.body.trim() === '' ? <p className="text-lg">{tp('emptyBody')}</p> : <PageBody html={html} />}
      </article>
    );
  }

  const [descriptionHtml, recent, pending] = await Promise.all([
    space.description.trim() === '' ? Promise.resolve('') : renderMarkdown(space.description),
    listPages(session.workspace.id, { spaceId: space.id, orderBy: 'updated', limit: 10 }),
    canWriteSpace(session, space.id) ? countPendingPages(session.workspace.id, space.id) : 0,
  ]);
  const nameOf = await resolveActors(
    session.workspace.id,
    recent.map((page) => ({ type: page.updatedByType, id: page.updatedById })),
  );

  return (
    <div>
      {notice}
      <PageHead
        title={space.name}
        {...crumbs}
        actions={actions}
        lead={descriptionHtml ? <PageBody html={descriptionHtml} /> : t('noDescription')}
      />

      {pending > 0 ? (
        <Section titleId="attention" title={t('attention')}>
          <div className="row border-b-0">
            <div>
              <span className="row-title">{tr('pendingBadgeLabel', { count: pending })}</span>
              <p className="mt-0.5 text-sm text-muted-foreground">{t('pendingNote')}</p>
            </div>
            <Link href={spaceChangesHref(space.key)} className="alink cover shrink-0">
              {tr('reviewLink')}
            </Link>
          </div>
        </Section>
      ) : null}

      {recent.length === 0 ? (
        <div className="sec">
          <div className="col-span-full grid max-w-[44rem] justify-items-start gap-4">
            <p className="text-lg">{t('emptyIntro')}</p>
            {space.archivedAt || !canWriteSpace(session, space.id) ? null : (
              <Link href={newSpacePageHref(space.key)} className={buttonVariants()}>
                {tp('new')}
              </Link>
            )}
            <Link href="/guide#spaces" className="tlink text-sm">
              {tp('whatIsThis')}
            </Link>
          </div>
        </div>
      ) : (
        <Section
          titleId="recent"
          title={tp('recentHeading')}
          note={
            <Link href={spaceChangesHref(space.key, 'all')} className="tlink inline-flex min-h-8 items-center text-foreground">
              {tr('tabAll')}
            </Link>
          }
        >
          <ul className="rows">
            {recent.map((page) => {
              const by = nameOf({ type: page.updatedByType, id: page.updatedById });
              return (
                <li key={page.id} className="row">
                  <div>
                    <Link href={spacePageHref(space.key, page.id)} className="row-title cover">
                      {page.title}
                    </Link>
                    <p className="mt-0.5 text-sm text-muted-foreground">{tp(`kind_${page.kind}`)}</p>
                  </div>
                  <Who type={by.type} id={by.id} name={by.label} className="shrink-0">
                    <When at={page.updatedAt} />
                  </Who>
                </li>
              );
            })}
          </ul>
        </Section>
      )}
    </div>
  );
}
