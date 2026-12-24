import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { buttonVariants } from '@/components/ui/button';
import { PageHead } from '@/components/page-head';
import { loginHref } from '@/lib/login-href';
import { canCommentSpace } from '@/lib/roles';
import { listDiscussions, wasClosedForInactivity } from '@/lib/discussions/service';
import { readDiscussionPolicy } from '@/lib/discussions/retention';
import { getSessionContext } from '@/lib/session';
import {
  newSpaceDiscussionHref,
  spaceDiscussionHref,
  spaceDiscussionsHref,
  spaceHref,
  spacePageHref,
} from '@/lib/spaces/urls';
import { cn } from '@/lib/utils';
import { getWhen } from '@/lib/when';
import { findPage, findSpaceByKey } from '@/lib/spaces/visibility';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ key: string }>; searchParams: Promise<{ status?: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('discussions');
  return { title: t('title') };
}

/**
 * A space's discussions.
 *
 * No live updates: a discussion moves at the speed of the work it is about, and
 * a page that refetches itself would spend an instance's budget to save a
 * keystroke. Reload the page to see new messages — the thread says as much.
 */
export default async function SpaceDiscussionsPage({ params, searchParams }: Props) {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }
  const space = await findSpaceByKey(session, (await params).key);
  if (!space) {
    notFound();
  }

  const t = await getTranslations('discussions');
  const when = await getWhen();

  const requested = (await searchParams).status;
  const status = requested === 'open' || requested === 'resolved' ? requested : undefined;
  const entries = await listDiscussions(session.workspace.id, space.id, { status });
  const policy = readDiscussionPolicy(space.settings);

  // The pages threads are about, in one pass rather than one query per row.
  const pageIds = [...new Set(entries.map((entry) => entry.pageId).filter((id): id is string => !!id))];
  const pageTitles = new Map<string, string>();
  for (const pageId of pageIds) {
    const page = await findPage(session, pageId);
    if (page) pageTitles.set(pageId, page.title);
  }

  const filters: Array<{ key: string; value: 'open' | 'resolved' | undefined }> = [
    { key: 'filterAll', value: undefined },
    { key: 'filterOpen', value: 'open' },
    { key: 'filterResolved', value: 'resolved' },
  ];

  const mayOpen = space.archivedAt === null && canCommentSpace(session, space.id);

  return (
    <div>
      <PageHead
        title={t('title')}
        crumbsLabel={t('breadcrumbLabel')}
        crumbs={[{ label: space.name, href: spaceHref(space.key) }, { label: t('title') }]}
        actions={
          mayOpen ? (
            <Link href={newSpaceDiscussionHref(space.key)} className={buttonVariants({ size: 'sm' })}>
              {t('new')}
            </Link>
          ) : null
        }
        lead={
          <>
            {t('intro')}{' '}
            {t('retentionSummary', { idleDays: policy.idleDays, retentionDays: policy.retentionDays })}
          </>
        }
      >
        <nav aria-label={t('filterLabel')} className="seg mt-6">
          {filters.map((filter) => (
            <Link
              key={filter.key}
              href={
                filter.value ? `${spaceDiscussionsHref(space.key)}?status=${filter.value}` : spaceDiscussionsHref(space.key)
              }
              aria-current={status === filter.value ? 'true' : undefined}
            >
              {t(filter.key)}
            </Link>
          ))}
        </nav>
      </PageHead>

      <div className="border-t-2 border-foreground pt-3">
        {entries.length === 0 ? (
          <div className="grid justify-items-start gap-4 pt-1">
            <p className="text-lg">{status ? t('emptyFiltered') : t('empty')}</p>
            <Link href="/guide#discussions" className="tlink text-sm">
              {t('whatIsThis')}
            </Link>
          </div>
        ) : (
          <ul className="rows">
            {entries.map((entry) => (
              <li key={entry.id} className="row">
                <div>
                  <Link href={spaceDiscussionHref(space.key, entry.id)} className="row-title cover">
                    {entry.title}
                  </Link>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {[
                      t('messageCount', { count: entry.messageCount }),
                      t('participantsLabel', { names: entry.participants.map((who) => who.label).join(', ') }),
                      ...(wasClosedForInactivity(entry) ? [t('closedForInactivity')] : []),
                      t(entry.status === 'open' ? 'closesAt' : 'deletedAt', {
                        at: entry.expiresAt ? when(entry.expiresAt, { dayOnly: true }) : '—',
                      }),
                    ].join('. ')}
                  </p>
                  {entry.pageId || entry.decisionPageId ? (
                    <p className="mt-0.5 flex flex-wrap gap-x-4 text-sm text-muted-foreground">
                      {entry.pageId ? (
                        <span>
                          {t('aboutLabel')}:{' '}
                          <Link href={spacePageHref(space.key, entry.pageId)} className="tlink above">
                            {pageTitles.get(entry.pageId) ?? entry.pageId}
                          </Link>
                        </span>
                      ) : null}
                      {entry.decisionPageId ? (
                        <Link href={spacePageHref(space.key, entry.decisionPageId)} className="tlink above">
                          {t('decisionPageLink')}
                        </Link>
                      ) : null}
                    </p>
                  ) : null}
                </div>
                <span className={cn('shrink-0 text-sm', entry.status === 'open' ? 'font-semibold' : 'text-muted-foreground')}>
                  {entry.status === 'open' ? t('statusOpen') : t('statusResolved')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
