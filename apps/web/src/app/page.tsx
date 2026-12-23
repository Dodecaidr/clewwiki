import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';

import { InboxEntry } from '@/components/inbox-entry';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardBody } from '@/components/ui/card';
import { getFirstSteps, listAdministratorNames, listChangedPages, listRecentWork } from '@/lib/home';
import { getInbox } from '@/lib/inbox/service';
import { countPendingBySpace, resolveActors } from '@/lib/reviews/service';
import { canWriteSpace, mayCreateSpaces } from '@/lib/roles';
import { getSessionContext, getSignedInUser } from '@/lib/session';
import { listSpaceSummaries } from '@/lib/spaces/service';
import { newSpacePageHref, spaceChangesHref, spaceHref, spaceImportHref, spacePageHref } from '@/lib/spaces/urls';
import { cn, formatDateTime } from '@/lib/utils';
import { hideFirstStepsAction } from '@/lib/view/actions';
import { FIRST_STEPS_COOKIE } from '@/lib/view/prefs';
import { hasAnyUser } from '@/lib/workspace';

export const dynamic = 'force-dynamic';

const WAITING_ROWS = 5;
const WORK_ROWS = 5;
const CHANGED_ROWS = 10;
const link = 'text-muted-foreground underline underline-offset-2 hover:text-foreground';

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
      <div className="grid gap-8">
        <div className="grid gap-3">
          <h1 className="text-3xl font-semibold tracking-tight">{t('title')}</h1>
          <p className="max-w-2xl text-muted-foreground">{t('tagline')}</p>
        </div>
        <Card>
          <CardBody className="text-sm text-muted-foreground">
            <p>
              {t('signedOutHint')}{' '}
              <Link href="/login" className="underline underline-offset-2 hover:text-foreground">
                {t('signInLink')}
              </Link>
            </p>
          </CardBody>
        </Card>
      </div>
    );
  }

  const format = await getFormatter();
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
      limit: WAITING_ROWS,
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
  const waiting = unread.length > 0 || toReview.length > 0;
  const hasFeed = waiting || work.length > 0 || changed.length > 0;
  const steppable = steps !== null && Object.values(steps).some((done) => !done) ? steps : null;
  const firstSpace = inUse[0];

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
      <h1 className="text-2xl font-semibold tracking-tight">{t('heading')}</h1>

      {steppable ? (
        <section aria-labelledby="first-steps" className="grid gap-3 rounded-(--radius-base) border border-border bg-card p-5">
          <div className="flex items-start justify-between gap-3">
            <h2 id="first-steps" className="font-semibold">
              {t('stepsHeading')}
            </h2>
            <form action={hideFirstStepsAction}>
              <button type="submit" className={cn(link, 'text-sm')}>
                {t('stepsHide')}
              </button>
            </form>
          </div>
          <ol className="grid gap-2 text-sm">
            {(
              [
                ['space', '/spaces/new'],
                ['page', firstSpace ? newSpacePageHref(firstSpace.key) : null],
                ['people', '/settings/members'],
                ['agent', '/connect'],
              ] as const
            ).map(([step, href]) => (
              <li key={step} className="flex items-baseline gap-2">
                <span aria-hidden className={steppable[step] ? 'text-success' : 'text-muted-foreground'}>
                  {steppable[step] ? '✓' : '○'}
                </span>
                {steppable[step] ? (
                  <span className="text-muted-foreground">
                    {t(`step_${step}`)}
                    <span className="sr-only"> ({t('stepDone')})</span>
                  </span>
                ) : href === null ? (
                  <span>{t(`step_${step}`)}</span>
                ) : (
                  <span>
                    <Link href={href} className="font-medium underline underline-offset-2">
                      {t(`step_${step}`)}
                    </Link>
                    {step === 'page' && firstSpace ? (
                      <>
                        {' '}
                        {t('stepOr')}{' '}
                        <Link href={spaceImportHref(firstSpace.key)} className="font-medium underline underline-offset-2">
                          {t('stepImport')}
                        </Link>
                      </>
                    ) : null}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      <div
        className={cn(
          'grid grid-cols-[minmax(0,1fr)] gap-8',
          hasFeed && 'lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[auto_auto_1fr] lg:gap-x-10',
        )}
      >
        {waiting ? (
          <section aria-labelledby="waiting" className="grid content-start gap-3">
            <div className="flex items-baseline justify-between gap-3">
              <h2 id="waiting" className="font-semibold">
                {t('waitingHeading')}
              </h2>
              <Link href="/inbox" className={cn(link, 'text-sm')}>
                {t('allInbox')}
              </Link>
            </div>
            {toReview.length > 0 ? (
              <ul className="grid gap-2 text-sm">
                {toReview.map((space) => (
                  <li key={space.id}>
                    <Link
                      href={spaceChangesHref(space.key)}
                      className="flex min-h-11 items-center justify-between gap-3 rounded-(--radius-base) border border-warning/60 bg-warning/10 px-4 py-2 hover:bg-warning/20"
                    >
                      <span className="min-w-0 [overflow-wrap:anywhere]">{t('toReview', { space: space.name })}</span>
                      <span className="font-medium tabular-nums">{pending.get(space.id)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}
            {unread.length > 0 ? (
              <ul className="grid gap-2">
                {unread.map((item) => (
                  <InboxEntry key={`${item.kind}:${item.id}`} item={item} />
                ))}
              </ul>
            ) : null}
          </section>
        ) : null}

        {work.length > 0 ? (
          <section aria-labelledby="work" className="grid content-start gap-3">
            <h2 id="work" className="font-semibold">
              {t('workHeading')}
            </h2>
            <PageList
              rows={work.map((item) => ({
                id: item.pageId ?? item.id,
                href: spacePageHref(item.space.key, item.pageId ?? ''),
                title: item.title,
                note: `${item.space.key} · ${item.by.type === 'user' ? t(`did_${item.kind}`) : t(`agentDid_${item.kind}`, { name: nameOf(item.by).label })} · ${formatDateTime(format, item.at)}`,
              }))}
            />
          </section>
        ) : null}

        <section
          aria-labelledby="spaces"
          className={cn('grid content-start gap-3', hasFeed && 'lg:col-start-2 lg:row-span-3 lg:row-start-1')}
        >
          <div className="flex items-center justify-between gap-3">
            <h2 id="spaces" className="font-semibold">
              {t('spacesHeading')}
            </h2>
            {mayCreate ? (
              <Link
                href="/spaces/new"
                className={cn(buttonVariants({ size: 'sm', variant: spaces.length === 0 ? 'primary' : 'outline' }), 'max-lg:h-11')}
              >
                {t('createSpace')}
              </Link>
            ) : null}
          </div>
          {spaces.length === 0 ? (
            <Card>
              <CardBody className="grid justify-items-start gap-3 text-sm text-muted-foreground">
                <p>{mayCreate ? t('spacesEmptyAdmin') : t('spacesEmptyMember', { names: administrators.join(', ') })}</p>
                <Link href="/guide#spaces" className={link}>
                  {t('readGuide')}
                </Link>
              </CardBody>
            </Card>
          ) : (
            <ul className={cn('grid gap-3', hasFeed ? 'sm:max-lg:grid-cols-2' : 'sm:grid-cols-2')}>
              {spaces.map((space) => (
                <li
                  key={space.id}
                  className="relative grid content-start gap-1.5 rounded-(--radius-base) border border-border bg-card px-4 py-3 hover:bg-secondary"
                >
                  <div className="flex items-baseline gap-2">
                    {space.icon ? <span aria-hidden>{space.icon}</span> : null}
                    <Link
                      href={spaceHref(space.key)}
                      className="min-w-0 font-medium underline-offset-2 [overflow-wrap:anywhere] after:absolute after:inset-0 hover:underline"
                    >
                      {space.name}
                    </Link>
                    <span className="ml-auto shrink-0 font-mono text-xs text-muted-foreground">
                      {space.key}
                      {space.archivedAt ? ` · ${t('archivedBadge')}` : ''}
                    </span>
                  </div>
                  {space.description ? (
                    <p className="line-clamp-2 text-sm text-muted-foreground">{space.description}</p>
                  ) : null}
                  <p className="text-xs text-muted-foreground">
                    {t('pageCount', { count: space.pageCount })}
                    {' · '}
                    {space.lastUpdatedAt
                      ? t('lastUpdated', {
                          at: formatDateTime(format, space.lastUpdatedAt) ?? '—',
                          name:
                            space.lastUpdatedBy?.name ??
                            (space.lastUpdatedBy?.type === 'agent' ? t('someAgent') : t('someone')),
                        })
                      : t('neverUpdated')}
                  </p>
                </li>
              ))}
            </ul>
          )}
          <Link href={showArchived ? '/' : '/?archived=1'} className={cn(link, 'justify-self-start text-sm')}>
            {showArchived ? t('hideArchived') : t('showArchived')}
          </Link>
        </section>

        {changed.length > 0 ? (
          <section aria-labelledby="changed" className="grid content-start gap-3">
            <h2 id="changed" className="font-semibold">
              {t('changedHeading')}
            </h2>
            <PageList
              rows={changed.map((page) => ({
                id: page.id,
                href: spacePageHref(page.space.key, page.id),
                title: page.title,
                note: `${page.space.key} · ${nameOf(page.by).label} · ${formatDateTime(format, page.updatedAt)}`,
              }))}
            />
          </section>
        ) : null}
      </div>
    </div>
  );
}

function PageList({ rows }: { rows: Array<{ id: string; href: string; title: string; note: string }> }) {
  return (
    <ul className="divide-y divide-border rounded-(--radius-base) border border-border">
      {rows.map((row) => (
        <li key={row.id} className="relative grid gap-0.5 px-4 py-2.5 hover:bg-secondary">
          <Link
            href={row.href}
            className="text-sm font-medium underline-offset-2 [overflow-wrap:anywhere] after:absolute after:inset-0 hover:underline"
          >
            {row.title}
          </Link>
          <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{row.note}</span>
        </li>
      ))}
    </ul>
  );
}
