import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { Card, CardBody } from '@/components/ui/card';
import { loginHref } from '@/lib/login-href';
import { buildOverview, countOpenProblems, isMerged, lastSyncedAt, listReleases, listStreams, OPEN_STATES } from '@/lib/development/service';
import type { StreamRecord } from '@/lib/development/service';
import { readRepositorySettings } from '@/lib/repository';
import { canWriteSpace } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';
import { spaceDevelopmentHref, spaceReleaseHref } from '@/lib/spaces/urls';
import { findSpaceByKey } from '@/lib/spaces/visibility';
import { cn } from '@/lib/utils';

import { NewReleaseForm, NewStreamForm, QuickReleaseForm, SyncButton } from './forms';
import { dueLabel, MergedBar, ReleaseBadge, releaseStatus } from './release-status';
import { buildRows } from './rows';
import { StreamRow } from './stream-row';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('development');
  return { title: t('title') };
}

const TABS = ['releases', 'streams', 'shipped'] as const;
const FILTERS = ['all', 'open', 'merged', 'paused', 'dropped'] as const;

const PANEL = 'rounded-(--radius-base) border border-border px-4 py-3 text-sm';

/**
 * Development in three lists: the releases ahead and what each still lacks,
 * every line of work, and what has gone out. What was merged with no release
 * to ship in stands above the first, because it is what a team loses.
 */
export default async function DevelopmentPage({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<{ tab?: string; show?: string }>;
}) {
  const session = await getSessionContext();
  if (!session) redirect(await loginHref());
  const { key } = await params;
  const space = await findSpaceByKey(session, key);
  if (!space) notFound();
  const query = await searchParams;
  const tab = TABS.find((name) => name === query.tab) ?? 'releases';
  const show = FILTERS.find((name) => name === query.show) ?? 'all';

  const t = await getTranslations('development');
  const format = await getFormatter();
  const [streams, releases] = await Promise.all([
    listStreams(session.workspace.id, space.id),
    listReleases(session.workspace.id, space.id),
  ]);
  const problems = await countOpenProblems(session.workspace.id, streams.map((stream) => stream.id));
  const overview = buildOverview(streams, releases);
  const { rows, labels } = await buildRows(session.workspace, space.key, streams, releases, problems);
  const writer = canWriteSpace(session, space.id) && space.archivedAt === null;
  const hasRepository = readRepositorySettings(space.settings) !== null;
  const plannedOptions = releases
    .filter((release) => release.state === 'planned' && release.cancelledAt === null)
    .map((release) => ({ id: release.id, name: release.name }));
  const synced = lastSyncedAt(streams);
  const base = spaceDevelopmentHref(space.key);

  // Overdue and soonest first; what has no date waits at the end.
  const planned = await Promise.all(
    overview.releases
      .filter((entry) => entry.release.state === 'planned')
      .sort((a, b) => (a.release.dueOn ?? '9999').localeCompare(b.release.dueOn ?? '9999'))
      .map(async (entry) => ({ ...entry, due: await dueLabel(entry.release.dueOn) })),
  );
  const shipped = overview.releases
    .filter((entry) => entry.release.state === 'shipped')
    .sort((a, b) => (b.release.shippedAt?.getTime() ?? 0) - (a.release.shippedAt?.getTime() ?? 0));
  const cancelled = releases.filter((release) => release.cancelledAt !== null);

  const matches: Record<(typeof FILTERS)[number], (stream: StreamRecord) => boolean> = {
    all: () => true,
    open: (stream) => (OPEN_STATES as readonly string[]).includes(stream.state) && stream.state !== 'paused' && !isMerged(stream),
    merged: (stream) => stream.state !== 'dropped' && isMerged(stream),
    paused: (stream) => stream.state === 'paused' && !isMerged(stream),
    dropped: (stream) => stream.state === 'dropped',
  };
  const listed = streams.filter(matches[show]);

  const streamList = (items: StreamRecord[]) => (
    <ul className="grid gap-2">
      {items.map((stream) => {
        const data = rows.get(stream.id);
        const filed = stream.releaseId !== null && plannedOptions.some((release) => release.id === stream.releaseId);
        return data ? (
          <StreamRow
            key={stream.id}
            row={data}
            labels={labels}
            trailing={
              writer && !filed && stream.state !== 'dropped' && !(isMerged(stream) && stream.releaseId) ? (
                <QuickReleaseForm spaceKey={space.key} streamId={stream.id} releases={plannedOptions} />
              ) : null
            }
          />
        ) : null;
      })}
    </ul>
  );

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">{t('title')}</h1>
          <p className="max-w-3xl text-sm text-muted-foreground">{t('intro')}</p>
        </div>
        {hasRepository ? (
          <div className="grid gap-1">
            {writer ? <SyncButton spaceKey={space.key} /> : null}
            <p className="text-xs text-muted-foreground">
              {synced ? t('syncedAgo', { when: format.relativeTime(synced, new Date()) }) : t('neverSynced')}
            </p>
          </div>
        ) : null}
      </div>
      {!hasRepository ? <p className="text-xs text-muted-foreground">{t('noRepository')}</p> : null}

      <nav aria-label={t('title')} className="flex gap-1 overflow-x-auto border-b border-border text-sm">
        {(
          [
            ['releases', t('tabReleases'), planned.length],
            ['streams', t('tabStreams'), streams.length],
            ['shipped', t('tabShipped'), shipped.length],
          ] as const
        ).map(([name, label, count]) => (
          <Link
            key={name}
            href={name === 'releases' ? base : `${base}?tab=${name}`}
            aria-current={tab === name ? 'page' : undefined}
            className={cn(
              '-mb-px whitespace-nowrap border-b-2 px-3 py-2',
              tab === name ? 'border-primary font-medium' : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {label} <span className="text-xs text-muted-foreground">{count}</span>
          </Link>
        ))}
      </nav>

      {tab === 'releases' ? (
        <>
          {overview.mergedUnreleased.length > 0 ? (
            <details className={cn(PANEL, 'border-warning')}>
              <summary className="cursor-pointer font-medium">{t('moreMerged', { count: overview.mergedUnreleased.length })}</summary>
              <div className="mt-3 grid gap-3">
                <p className="text-xs text-muted-foreground">{t('mergedUnreleasedIntro')}</p>
                {streamList(overview.mergedUnreleased)}
              </div>
            </details>
          ) : null}

          {planned.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('firstRelease')}</p>
          ) : (
            <ul className="grid gap-2">
              {planned.map(({ release, streams: included, missing, due }) => {
                const open = included.reduce((sum, stream) => sum + (problems.get(stream.id) ?? 0), 0);
                return (
                  <li key={release.id}>
                    <Link
                      href={spaceReleaseHref(space.key, release.id)}
                      className={cn(PANEL, 'grid gap-2 hover:bg-muted sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center')}
                    >
                      <span className="grid min-w-0 gap-1">
                        <span className="break-words font-medium">{release.name}</span>
                        <span className={cn('text-xs', due.late ? 'text-destructive' : 'text-muted-foreground')}>{due.text}</span>
                      </span>
                      <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        {open > 0 ? <span className="text-xs text-warning">{labels.problems(open)}</span> : null}
                        {included.length > 0 ? (
                          <MergedBar
                            merged={included.length - missing.length}
                            total={included.length}
                            label={t('progress', { merged: included.length - missing.length, total: included.length })}
                          />
                        ) : null}
                        <ReleaseBadge status={releaseStatus(release, included.length, missing.length)} />
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}

          {writer ? (
            <details className={PANEL} open={planned.length === 0}>
              <summary className="cursor-pointer font-medium">{t('newReleaseHeading')}</summary>
              <div className="mt-3 grid gap-3">
                <p className="text-xs text-muted-foreground">{t('newReleaseIntro')}</p>
                <NewReleaseForm spaceKey={space.key} />
              </div>
            </details>
          ) : null}

          {cancelled.length > 0 ? (
            <details className={PANEL}>
              <summary className="cursor-pointer text-muted-foreground">{t('cancelledHeading', { count: cancelled.length })}</summary>
              <ul className="mt-3 grid gap-1">
                {cancelled.map((release) => (
                  <li key={release.id}>
                    <Link href={spaceReleaseHref(space.key, release.id)} className="hover:underline">
                      {release.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      ) : null}

      {tab === 'streams' ? (
        <>
          <nav aria-label={t('state')} className="flex flex-wrap gap-1.5 text-xs">
            {FILTERS.map((name) => (
              <Link
                key={name}
                href={name === 'all' ? `${base}?tab=streams` : `${base}?tab=streams&show=${name}`}
                aria-current={show === name ? 'true' : undefined}
                className={cn(
                  'rounded-full border px-2.5 py-1',
                  show === name ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-muted',
                )}
              >
                {t(`filter${name.charAt(0).toUpperCase()}${name.slice(1)}`)} {streams.filter(matches[name]).length}
              </Link>
            ))}
          </nav>
          {listed.length === 0 ? <p className="text-sm text-muted-foreground">{t('nothingHere')}</p> : streamList(listed)}
          {writer ? (
            <details className={PANEL}>
              <summary className="cursor-pointer font-medium">{t('newStreamHeading')}</summary>
              <div className="mt-3 grid gap-3">
                <p className="text-xs text-muted-foreground">{t('newStreamIntro')}</p>
                <NewStreamForm spaceKey={space.key} releases={plannedOptions} />
              </div>
            </details>
          ) : null}
        </>
      ) : null}

      {tab === 'shipped' ? (
        shipped.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noShipped')}</p>
        ) : (
          <Card>
            <CardBody className="grid gap-0 p-0">
              {shipped.map(({ release }) => {
                const without = release.shippedItems?.filter((item) => !item.included).length ?? 0;
                const firstLine = release.notes
                  .split('\n')
                  .filter((line) => !/^\s*#/.test(line))
                  .map((line) => line.replace(/^[>*\s-]+/, '').trim())
                  .find((line) => line !== '');
                return (
                  <Link
                    key={release.id}
                    href={spaceReleaseHref(space.key, release.id)}
                    className="grid gap-1 border-b border-border px-4 py-3 text-sm last:border-b-0 hover:bg-muted"
                  >
                    <span className="flex flex-wrap items-baseline gap-x-3">
                      <span className="font-medium">{release.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {release.shippedAt ? format.dateTime(release.shippedAt, { dateStyle: 'medium' }) : ''}
                      </span>
                      {without > 0 ? <span className="text-xs text-warning">{t('withoutCount', { count: without })}</span> : null}
                    </span>
                    {firstLine ? <span className="truncate text-xs text-muted-foreground">{firstLine}</span> : null}
                  </Link>
                );
              })}
            </CardBody>
          </Card>
        )
      ) : null}
    </div>
  );
}
