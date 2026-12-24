import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { PageHead } from '@/components/page-head';
import { buttonVariants } from '@/components/ui/button';
import { Section } from '@/components/ui/section';
import { loginHref } from '@/lib/login-href';
import { buildOverview, countOpenProblems, isMerged, lastSyncedAt, listReleases, listStreams, OPEN_STATES } from '@/lib/development/service';
import type { StreamRecord } from '@/lib/development/service';
import { readRepositorySettings } from '@/lib/repository';
import { canWriteSpace } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';
import { spaceDevelopmentHref, spaceHref, spaceReleaseHref } from '@/lib/spaces/urls';
import { findSpaceByKey } from '@/lib/spaces/visibility';
import { cn } from '@/lib/utils';

import { NewReleaseForm, NewStreamForm, QuickReleaseForm, SyncButton } from './forms';
import { dueLabel, MergedBar, ReleaseBadge, releaseStatus } from './release-status';
import { buildRows } from './rows';
import { StreamFacts, StreamRow } from './stream-row';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('development');
  return { title: t('title') };
}

const TABS = ['releases', 'streams', 'shipped'] as const;
const FILTERS = ['all', 'open', 'merged', 'paused', 'dropped'] as const;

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
    <ul className="rows">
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

  const openForm = tab === 'streams' ? 'new-stream' : 'new-release';

  return (
    <div>
      <PageHead
        title={t('title')}
        crumbsLabel={t('title')}
        crumbs={[{ label: space.name, href: spaceHref(space.key) }, { label: t('title') }]}
        actions={
          writer ? (
            <>
              {tab === 'shipped' ? null : (
                <a href={`#${openForm}`} className={buttonVariants({ size: 'sm' })}>
                  {t(tab === 'streams' ? 'newStreamHeading' : 'newReleaseHeading')}
                </a>
              )}
              {hasRepository ? <SyncButton spaceKey={space.key} /> : null}
            </>
          ) : null
        }
        lead={
          <>
            {t('intro')}{' '}
            <span className="text-muted-foreground">
              {!hasRepository
                ? t('noRepository')
                : synced
                  ? t('syncedAgo', { when: format.relativeTime(synced, new Date()) })
                  : t('neverSynced')}
            </span>
          </>
        }
      />

      <nav aria-label={t('title')} className="tabs mb-8">
        {(
          [
            ['releases', t('tabReleases'), planned.length],
            ['streams', t('tabStreams'), streams.length],
            ['shipped', t('tabShipped'), shipped.length],
          ] as const
        ).map(([name, label, count]) => (
          <Link key={name} href={name === 'releases' ? base : `${base}?tab=${name}`} aria-current={tab === name ? 'page' : undefined}>
            {label} {count}
          </Link>
        ))}
      </nav>

      {tab === 'releases' ? (
        <>
          {overview.mergedUnreleased.length > 0 ? (
            <details className="mb-8" open={planned.length === 0}>
              <summary className="band cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  <strong>{t('moreMerged', { count: overview.mergedUnreleased.length })}</strong>{' '}
                  <span className="font-mono text-sm">
                    {overview.mergedUnreleased
                      .slice(0, 3)
                      .map((stream) => stream.title)
                      .join(', ')}
                    {overview.mergedUnreleased.length > 3 ? '…' : ''}
                  </span>
                </span>
                <span className="alink">{t(writer ? 'chooseRelease' : 'showList')}</span>
              </summary>
              <div className="px-4 pt-4 max-sm:px-0">
                <p className="max-w-[44rem] text-sm text-muted-foreground">{t('mergedUnreleasedIntro')}</p>
                {streamList(overview.mergedUnreleased)}
              </div>
            </details>
          ) : null}

          {planned.length === 0 ? <p className="mb-8 text-muted-foreground">{t('firstRelease')}</p> : null}
          {planned.map(({ release, streams: included, missing, due }) => {
            const open = included.reduce((sum, stream) => sum + (problems.get(stream.id) ?? 0), 0);
            const href = spaceReleaseHref(space.key, release.id);
            const merged = included.length - missing.length;
            return (
              <section key={release.id} aria-labelledby={`release-${release.id}`} className="sec">
                <div className="grid content-start justify-items-start gap-2 text-sm">
                  <h2
                    id={`release-${release.id}`}
                    className={cn('font-bold tracking-tight [overflow-wrap:anywhere]', [...release.name].length <= 6 ? 'text-6xl leading-none' : 'sec-title')}
                  >
                    {release.name}
                  </h2>
                  <p className={due.late ? 'font-semibold text-destructive' : 'text-muted-foreground'}>{due.text}</p>
                  <Link href={href} aria-label={t('openReleaseNamed', { name: release.name })} className="tlink">
                    {t('openRelease')}
                  </Link>
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                    <MergedBar merged={merged} total={included.length} className="min-w-40 flex-1" />
                    <span>
                      <ReleaseBadge status={releaseStatus(release, included.length, missing.length)} />
                      {included.length > 0 ? <strong className="font-semibold">: {t('progress', { merged, total: included.length })}</strong> : null}
                      {open > 0 ? <span className="text-muted-foreground">, {labels.problems(open)}</span> : null}
                    </span>
                  </div>
                  {missing.length > 0 ? (
                    <>
                      <h3 className="mt-4 text-sm font-semibold">{t('blockersTitle')}</h3>
                      <ul className="rows">
                        {missing.map((stream) => {
                          const row = rows.get(stream.id);
                          return row ? (
                            <li key={stream.id} className="row">
                              <div className="grid min-w-0 gap-1">
                                <Link
                                  href={row.href}
                                  className={cn('row-title cover', row.ref === row.title && 'font-mono text-base font-medium')}
                                >
                                  {row.title}
                                </Link>
                                <p className="text-sm text-muted-foreground">
                                  <StreamFacts row={row} labels={labels} />
                                </p>
                              </div>
                            </li>
                          ) : null;
                        })}
                      </ul>
                    </>
                  ) : null}
                </div>
              </section>
            );
          })}

          {writer ? (
            <Section id="new-release" title={t('newReleaseHeading')} titleId="new-release-title" note={<p>{t('newReleaseIntro')}</p>} className="scroll-mt-20">
              <NewReleaseForm spaceKey={space.key} />
            </Section>
          ) : null}

          {cancelled.length > 0 ? (
            <details className="border-t-2 border-foreground py-4 text-sm">
              <summary className="tlink cursor-pointer">{t('cancelledHeading', { count: cancelled.length })}</summary>
              <ul className="rows mt-3">
                {cancelled.map((release) => (
                  <li key={release.id} className="row">
                    <Link href={spaceReleaseHref(space.key, release.id)} className="row-title cover">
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
          <nav aria-label={t('state')} className="seg mb-4">
            {FILTERS.filter((name) => name === 'all' || name === show || streams.some(matches[name])).map((name) => (
              <Link
                key={name}
                href={name === 'all' ? `${base}?tab=streams` : `${base}?tab=streams&show=${name}`}
                aria-current={show === name ? 'true' : undefined}
              >
                {t(`filter${name.charAt(0).toUpperCase()}${name.slice(1)}`)} {streams.filter(matches[name]).length}
              </Link>
            ))}
          </nav>
          {listed.length === 0 ? <p className="py-4 text-muted-foreground">{t('nothingHere')}</p> : streamList(listed)}
          {writer ? (
            <Section
              id="new-stream"
              title={t('newStreamHeading')}
              titleId="new-stream-title"
              note={<p>{t('newStreamIntro')}</p>}
              className="mt-8 scroll-mt-20"
            >
              <NewStreamForm spaceKey={space.key} releases={plannedOptions} />
            </Section>
          ) : null}
        </>
      ) : null}

      {tab === 'shipped' ? (
        shipped.length === 0 ? (
          <p className="text-muted-foreground">{t('noShipped')}</p>
        ) : (
          <ul className="rows border-t-2 border-foreground pt-3">
            {shipped.map(({ release }) => {
              const without = release.shippedItems?.filter((item) => !item.included).length ?? 0;
              const firstLine = release.notes
                .split('\n')
                .filter((line) => !/^\s*#/.test(line))
                .map((line) => line.replace(/^[>*\s-]+/, '').trim())
                .find((line) => line !== '');
              return (
                <li key={release.id} className="row">
                  <div className="grid min-w-0 gap-1">
                    <Link href={spaceReleaseHref(space.key, release.id)} className="row-title cover">
                      {release.name}
                    </Link>
                    {firstLine ? <p className="truncate text-sm text-muted-foreground">{firstLine}</p> : null}
                    {without > 0 ? <p className="text-sm font-semibold">{t('withoutCount', { count: without })}</p> : null}
                  </div>
                  <span className="shrink-0 text-sm text-muted-foreground">
                    {release.shippedAt ? format.dateTime(release.shippedAt, { dateStyle: 'medium' }) : ''}
                  </span>
                </li>
              );
            })}
          </ul>
        )
      ) : null}
    </div>
  );
}
