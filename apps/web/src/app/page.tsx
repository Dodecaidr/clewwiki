import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { Icon } from '@/components/icons';
import { InboxEntry } from '@/components/inbox-entry';
import { PageHead } from '@/components/page-head';
import { buttonVariants } from '@/components/ui/button';
import { Section } from '@/components/ui/section';
import { When } from '@/components/when';
import { Who } from '@/components/who';
import { getFirstSteps, listAdministratorNames, listChangedPages, listRecentWork } from '@/lib/home';
import { getInbox, INBOX_MAX_LIMIT } from '@/lib/inbox/service';
import { countPendingBySpace, resolveActors } from '@/lib/reviews/service';
import { canWriteSpace, mayCreateSpaces } from '@/lib/roles';
import { getSessionContext, getSignedInUser } from '@/lib/session';
import { listSpaceSummaries } from '@/lib/spaces/service';
import { newSpacePageHref, spaceChangesHref, spaceHref, spaceImportHref, spacePageHref } from '@/lib/spaces/urls';
import { cn } from '@/lib/utils';
import { hideFirstStepsAction } from '@/lib/view/actions';
import { FIRST_STEPS_COOKIE } from '@/lib/view/prefs';
import { hasAnyUser } from '@/lib/workspace';

export const dynamic = 'force-dynamic';

const WAITING_ROWS = 5;
const WORK_ROWS = 5;
const CHANGED_ROWS = 10;
const link = 'tlink inline-flex min-h-8 items-center text-foreground';

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ archived?: string }>;
}) {
  // A fresh instance has no accounts, so the first visit goes to setup. This is
  // the only path by which an administrator account comes into existence.
  if (!(await hasAnyUser())) {
    redirect('/setup');
  }

  const session = await getSessionContext();
  const t = await getTranslations('home');

  if (!session && (await getSignedInUser())) {
    redirect('/pending');
  }

  if (!session) {
    return (
      <div>
        <PageHead title={t('title')} lead={t('tagline')} />
        <div className="sec">
          <div className="col-span-full grid justify-items-start gap-4">
            <p className="text-lg">{t('signedOutHint')}</p>
            <Link href="/login" className={buttonVariants()}>
              {t('signInLink')}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const cookieStore = await cookies();
  const showArchived = (await searchParams).archived === '1';
  const mayCreate = mayCreateSpaces(session);
  const isAdmin = session.role === 'admin';
  const spaces = await listSpaceSummaries(session.workspace.id, {
    includeArchived: showArchived,
    spaceIds: session.spaceIds,
  });
  const inUse = spaces.filter((space) => space.archivedAt === null);
  const inUseIds = inUse.map((space) => space.id);

  const [inbox, pending, work, changed, steps, administrators] = await Promise.all([
    getInbox({
      workspaceId: session.workspace.id,
      actor: { type: 'user', id: session.userId },
      spaceIds: session.spaceIds,
      limit: INBOX_MAX_LIMIT,
      unreadOnly: true,
    }),
    // Only where they could accept or revert it.
    countPendingBySpace(session.workspace.id, inUseIds.filter((id) => canWriteSpace(session, id))),
    listRecentWork({ workspace: session.workspace, userId: session.userId, spaceIds: inUseIds, limit: WORK_ROWS }),
    listChangedPages(session.workspace.id, inUseIds, CHANGED_ROWS),
    isAdmin && !cookieStore.has(FIRST_STEPS_COOKIE) ? getFirstSteps(session.workspace.id, session.userId) : null,
    spaces.length === 0 && !mayCreate ? listAdministratorNames(session.workspace.id) : [],
  ]);
  const nameOf = await resolveActors(session.workspace.id, [
    ...changed.map((page) => page.by),
    ...work.map((item) => item.by),
  ]);
  const unread = inbox.items.filter((item) => item.unread);
  const toReview = inUse.filter((space) => pending.has(space.id));
  const reviewCount = toReview.reduce((sum, space) => sum + (pending.get(space.id) ?? 0), 0);
  const waiting = unread.length + reviewCount;
  const steppable = steps !== null && Object.values(steps).some((done) => !done) ? steps : null;
  const firstSpace = inUse[0];
  const nameOfSpace = new Map(spaces.map((space) => [space.id, space.name]));
  const stepList = [
    ['space', '/spaces/new'],
    ['page', firstSpace ? newSpacePageHref(firstSpace.key) : null],
    ['people', '/settings/members'],
    ['agent', '/connect'],
  ] as const;

  return (
    <div>
      <h1 className="h1l mb-8 max-sm:mb-6">
        {waiting > 0
          ? t.rich('waitingHeading', { n: () => <span className="text-destructive tabular-nums">{waiting}</span> })
          : t('heading')}
      </h1>

      {steppable ? (
        <Section
          titleId="first-steps"
          title={t('stepsHeading')}
          note={
            <>
              <p>{t('stepsDone', { done: stepList.filter(([step]) => steppable[step]).length, total: stepList.length })}</p>
              <form action={hideFirstStepsAction}>
                <button type="submit" className="tlink min-h-8 text-foreground">
                  {t('stepsHide')}
                </button>
              </form>
            </>
          }
        >
          <ol className="rows">
            {stepList.map(([step, href], index) => (
              <li key={step} className="row">
                <div className="flex items-start gap-4">
                  <span
                    aria-hidden
                    className={cn(
                      'grid size-8 shrink-0 place-items-center border-2 border-foreground text-sm font-bold',
                      steppable[step] && 'bg-foreground text-background',
                    )}
                  >
                    {steppable[step] ? <Icon name="check" /> : index + 1}
                  </span>
                  <div className="min-w-0 pt-0.5">
                    {steppable[step] || href === null ? (
                      <span className={cn('row-title', steppable[step] && 'text-muted-foreground')}>
                        {t(`step_${step}`)}
                        {steppable[step] ? <span className="sr-only"> ({t('stepDone')})</span> : null}
                      </span>
                    ) : (
                      <Link href={href} className="row-title tlink">
                        {t(`step_${step}`)}
                      </Link>
                    )}
                    {step === 'page' && firstSpace && !steppable[step] ? (
                      <p className="text-sm text-muted-foreground">
                        {t('stepOr')}{' '}
                        <Link href={spaceImportHref(firstSpace.key)} className="tlink">
                          {t('stepImport')}
                        </Link>
                      </p>
                    ) : null}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </Section>
      ) : null}

      {unread.length > 0 ? (
        <Section
          titleId="answer"
          title={t('replyHeading', { count: unread.length })}
          note={
            <Link href="/inbox" className={link}>
              {t('allInbox')}
            </Link>
          }
        >
          <ul className="rows">
            {unread.slice(0, WAITING_ROWS).map((item) => (
              <InboxEntry key={`${item.kind}:${item.id}`} item={item} space={nameOfSpace.get(item.space.id)} />
            ))}
          </ul>
        </Section>
      ) : null}

      {toReview.length > 0 ? (
        <Section titleId="review" title={t('reviewHeading', { count: reviewCount })} note={<p>{t('reviewNote')}</p>}>
          <ul className="rows">
            {toReview.map((space) => (
              <li key={space.id} className="row">
                <div>
                  <span className="row-title">{t('toReview', { space: space.name, count: pending.get(space.id) ?? 0 })}</span>
                  <p className="mt-0.5 text-sm text-muted-foreground">{t('toReviewNote')}</p>
                </div>
                <Link href={spaceChangesHref(space.key)} className="alink cover shrink-0">
                  {t('reviewLink')}
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {work.length > 0 ? (
        <Section titleId="work" title={t('workHeading')} note={<p>{t('workNote')}</p>}>
          <ul className="rows">
            {work.map((item) => (
              <li key={item.pageId ?? item.id} className="row">
                <div>
                  <Link href={spacePageHref(item.space.key, item.pageId ?? '')} className="row-title cover">
                    {item.title}
                  </Link>
                  <p className="mt-0.5 text-sm text-muted-foreground [overflow-wrap:anywhere]">
                    {nameOfSpace.get(item.space.id) ?? item.space.key},{' '}
                    {item.by.type === 'user'
                      ? t(`did_${item.kind}`)
                      : t(`agentDid_${item.kind}`, { name: nameOf(item.by).label })}
                  </p>
                </div>
                <span className="shrink-0 text-sm text-muted-foreground">
                  <When at={item.at} />
                </span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {changed.length > 0 ? (
        <Section titleId="changed" title={t('changedHeading')} note={
            <>
              <p>{t('changedNote')}</p>
              <Link href="/changes" className={link}>
                {t('changedAll')}
              </Link>
            </>
          }>
          <ul className="rows">
            {changed.map((page) => (
              <li key={page.id} className="row">
                <div>
                  <Link href={spacePageHref(page.space.key, page.id)} className="row-title cover">
                    {page.title}
                  </Link>
                  <p className="mt-0.5 text-sm text-muted-foreground">{page.space.name}</p>
                </div>
                <Who type={page.by.type} id={page.by.id} name={nameOf(page.by).label} className="shrink-0">
                  <When at={page.updatedAt} />
                </Who>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section
        titleId="spaces"
        title={t('spacesHeading')}
        note={
          <>
            {mayCreate && spaces.length > 0 ? (
              <Link href="/spaces/new" className={link}>
                {t('createSpace')}
              </Link>
            ) : null}
            <Link href={showArchived ? '/' : '/?archived=1'} className={link}>
              {showArchived ? t('hideArchived') : t('showArchived')}
            </Link>
          </>
        }
      >
        {spaces.length === 0 ? (
          <div className="grid max-w-[44rem] justify-items-start gap-4 text-lg">
            <p>{mayCreate ? t('spacesEmptyAdmin') : t('spacesEmptyMember', { names: administrators.join(', ') })}</p>
            {mayCreate ? (
              <Link href="/spaces/new" className={buttonVariants()}>
                {t('createSpace')}
              </Link>
            ) : null}
            <Link href="/guide#spaces" className="tlink text-sm">
              {t('readGuide')}
            </Link>
          </div>
        ) : (
          <ul className="rows">
            {spaces.map((space) => (
              <li key={space.id} className="row">
                <div>
                  {space.icon ? <span aria-hidden>{space.icon} </span> : null}
                  <Link href={spaceHref(space.key)} className="row-title cover">
                    {space.name}
                  </Link>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    <span className="font-mono">{space.key}</span>, {t('pageCount', { count: space.pageCount })}
                    {space.archivedAt ? `, ${t('archivedBadge')}` : ''}
                  </p>
                  {space.description ? (
                    <p className="mt-0.5 line-clamp-2 max-w-[44rem] text-sm text-muted-foreground">{space.description}</p>
                  ) : null}
                </div>
                {space.lastUpdatedAt && space.lastUpdatedBy?.name ? (
                  <Who
                    type={space.lastUpdatedBy.type}
                    id={space.lastUpdatedBy.id}
                    name={space.lastUpdatedBy.name}
                    className="shrink-0"
                  >
                    <When at={space.lastUpdatedAt} />
                  </Who>
                ) : (
                  <span className="shrink-0 text-sm text-muted-foreground">
                    {space.lastUpdatedAt ? <When at={space.lastUpdatedAt} /> : t('neverUpdated')}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
