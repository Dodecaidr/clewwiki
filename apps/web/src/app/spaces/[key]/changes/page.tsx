import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { OldPages } from './old-pages';
import { ChangedSkills } from '@/components/changed-skills';
import { ReviewStatusBadge } from '@/components/review-status-badge';
import { PageHead } from '@/components/page-head';
import { buttonVariants } from '@/components/ui/button';
import { Section } from '@/components/ui/section';
import { When } from '@/components/when';
import { Who } from '@/components/who';
import { canWriteSpace } from '@/lib/roles';
import { loginHref } from '@/lib/login-href';
import { isPageServiceError } from '@/lib/pages/errors';
import { countPendingPages, listArchivedByAgents, listChanges, listPendingPages } from '@/lib/reviews/service';
import type { ChangeEntry } from '@/lib/reviews/service';
import { getSessionContext } from '@/lib/session';
import { listChangedSkills } from '@/lib/skills/service';
import { spaceChangesHref, spaceHref, spacePageChangesHref, spacePageHref } from '@/lib/spaces/urls';
import { cn } from '@/lib/utils';
import { findSpaceByKey } from '@/lib/spaces/visibility';

export const dynamic = 'force-dynamic';

const FEED_PAGE_SIZE = 50;
/** How long a page archived by an agent, and a skill somebody wrote, are listed. */
const ARCHIVED_DAYS = 14;

type Props = {
  params: Promise<{ key: string }>;
  searchParams: Promise<{ days?: string; view?: string; author?: string; before?: string }>;
};

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('reviews');
  return { title: t('title') };
}

/**
 * What changed in a space.
 *
 * The first view is the one a person opens this for: the pages agents have
 * written to since somebody last looked, one row per page. The second is every
 * revision in order, for the question "what happened here yesterday".
 */
export default async function SpaceChangesPage({ params, searchParams }: Props) {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }
  const space = await findSpaceByKey(session, (await params).key);
  if (!space) {
    notFound();
  }

  const t = await getTranslations('reviews');
  const ts = await getTranslations('spaces');
  const query = await searchParams;
  const showAll = query.view === 'all';
  const showOld = query.view === 'old';
  const author = query.author === 'agent' || query.author === 'user' ? query.author : undefined;

  let feed: ChangeEntry[] = [];
  if (showAll) {
    try {
      feed = await listChanges(session.workspace.id, space.id, {
        limit: FEED_PAGE_SIZE,
        before: query.before ?? null,
        authorType: author,
      });
    } catch (error) {
      // A cursor somebody edited by hand: start from the top rather than fail.
      if (!isPageServiceError(error)) throw error;
      redirect(spaceChangesHref(space.key, 'all'));
    }
  }
  const pending = showAll || showOld ? [] : await listPendingPages(session.workspace.id, space.id, 100);
  const waiting = showAll || showOld ? await countPendingPages(session.workspace.id, space.id) : pending.length;
  const archived = showAll || showOld
    ? []
    : await listArchivedByAgents(session.workspace.id, space.id, ARCHIVED_DAYS);
  const skills = showOld
    ? []
    : await listChangedSkills({
        workspaceId: session.workspace.id,
        spaceIds: [space.id],
        days: ARCHIVED_DAYS,
        authorType: showAll ? author : 'agent',
        untouchedByPeople: !showAll,
      });
  const tabs = [
    { label: t('tabPendingCount', { count: waiting }), href: spaceChangesHref(space.key), active: !showAll && !showOld },
    { label: t('tabAll'), href: spaceChangesHref(space.key, 'all'), active: showAll },
    { label: t('tabOld'), href: spaceChangesHref(space.key, 'old'), active: showOld },
  ];

  const last = feed[feed.length - 1];
  const olderHref =
    feed.length === FEED_PAGE_SIZE && last
      ? `${spaceChangesHref(space.key, 'all')}${author ? `&author=${author}` : ''}&before=${encodeURIComponent(last.cursor)}`
      : null;

  const authorFilters: Array<{ label: string; value: 'agent' | 'user' | undefined }> = [
    { label: t('filterEveryone'), value: undefined },
    { label: t('filterAgents'), value: 'agent' },
    { label: t('filterPeople'), value: 'user' },
  ];

  return (
    <div>
      <PageHead
        title={t('title')}
        crumbsLabel={ts('breadcrumbLabel')}
        crumbs={[{ label: space.name, href: spaceHref(space.key) }, { label: t('title') }]}
        lead={t('intro')}
      >
        <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
          <nav aria-label={t('viewLabel')} className="seg">
            {tabs.map((tab) => (
              <Link key={tab.href} href={tab.href} aria-current={tab.active ? 'page' : undefined}>
                {tab.label}
              </Link>
            ))}
          </nav>
          {showAll ? (
            <nav aria-label={t('filterLabel')} className="seg">
              {authorFilters.map((filter) => (
                <Link
                  key={filter.label}
                  href={`${spaceChangesHref(space.key, 'all')}${filter.value ? `&author=${filter.value}` : ''}`}
                  aria-current={author === filter.value ? 'true' : undefined}
                >
                  {filter.label}
                </Link>
              ))}
            </nav>
          ) : null}
        </div>
      </PageHead>

      {showOld ? (
        <OldPages
          workspaceId={session.workspace.id}
          space={space}
          days={query.days}
          mayWrite={!space.archivedAt && canWriteSpace(session, space.id)}
        />
      ) : showAll ? (
        <div className="border-t-2 border-foreground pt-3">
          {feed.length === 0 ? <p className="text-lg">{t('emptyAll')}</p> : null}
          <ul className="rows">
            {feed.map((entry) => (
              <li key={`${entry.page.id}-${entry.version}`} className="row">
                <div>
                  <Link
                    href={spacePageChangesHref(space.key, entry.page.id, { from: entry.version - 1, to: entry.version })}
                    className="row-title cover"
                  >
                    {entry.title}
                  </Link>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
                    {t('versionShort', { version: entry.version })}
                    <ReviewStatusBadge
                      status={entry.status}
                      label={entry.status === 'none' ? '' : t(`status.${entry.status}`)}
                    />
                  </p>
                </div>
                <Who type={entry.author.type} id={entry.author.id} name={entry.author.label} className="shrink-0">
                  <When at={entry.createdAt} />
                </Who>
              </li>
            ))}
          </ul>
          {olderHref ? (
            <Link href={olderHref} className={cn(buttonVariants({ variant: 'outline' }), 'mt-4')}>
              {t('older')}
            </Link>
          ) : null}
        </div>
      ) : pending.length === 0 ? (
        <div className="sec">
          <div className="col-span-full grid max-w-[44rem] justify-items-start gap-3">
            <h2 className="sec-title">{t('emptyPending')}</h2>
            <p className="text-lg text-muted-foreground">{t('emptyPendingNote')}</p>
            <div className="mt-2 flex flex-wrap items-center gap-x-6 gap-y-3">
              <Link href={spaceChangesHref(space.key, 'all')} className={buttonVariants({ variant: 'outline' })}>
                {t('showAllChanges')}
              </Link>
              <Link href="/guide#reviews" className="tlink text-sm">
                {t('whatIsThis')}
              </Link>
            </div>
          </div>
        </div>
      ) : (
        <div className="thread thread-list">
          {pending.map((entry) => {
            const [latest, ...others] = entry.authors;
            return (
              <Section
                key={entry.page.id}
                knot="agent"
                titleId={`page-${entry.page.id}`}
                title={
                  <Link href={spacePageHref(space.key, entry.page.id)} className="hover:underline">
                    {entry.page.title}
                  </Link>
                }
                note={
                  latest ? (
                    <>
                      <Who type={latest.type} id={latest.id} name={latest.label}>
                        <When at={entry.page.updatedAt} />
                      </Who>
                      {others.length > 0 ? <p>{others.map((who) => who.label).join(', ')}</p> : null}
                    </>
                  ) : null
                }
              >
                <p className="text-lg">
                  {entry.created
                    ? t('pendingCreated', { count: entry.revisionCount })
                    : t('pendingSince', { count: entry.revisionCount, version: entry.baselineVersion })}
                </p>
                {entry.stats ? (
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t('linesChanged', { added: entry.stats.added, removed: entry.stats.removed })}
                  </p>
                ) : null}
                <Link
                  href={spacePageChangesHref(space.key, entry.page.id)}
                  className={cn(buttonVariants({ variant: 'outline' }), 'mt-4')}
                >
                  {t('reviewLink')}
                </Link>
              </Section>
            );
          })}
        </div>
      )}
      <ChangedSkills
        workspaceId={session.workspace.id}
        skills={skills}
        note={t(showAll ? 'skillsNote' : 'skillsNoteAgents', { days: ARCHIVED_DAYS })}
      />
      {archived.length > 0 ? (
        <Section title={t('archivedHeading', { count: archived.length })} note={<p>{t('archivedNote', { days: ARCHIVED_DAYS })}</p>}>
          <ul className="rows">
            {archived.map((entry) => (
              <li key={entry.id} className="row">
                <Link href={spacePageHref(space.key, entry.id)} className="row-title cover">
                  {entry.title}
                </Link>
                <Who type={entry.by.type} id={entry.by.id} name={entry.by.label} className="shrink-0">
                  <When at={entry.at} />
                </Who>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
    </div>
  );
}
