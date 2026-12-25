import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTimeZone, getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { PageHead } from '@/components/page-head';
import { Who } from '@/components/who';
import { ReviewStatusBadge } from '@/components/review-status-badge';
import { Button } from '@/components/ui/button';
import { Section } from '@/components/ui/section';
import { loginHref } from '@/lib/login-href';
import {
  HISTORY_PAGE_SIZE,
  MAX_HISTORY_ENTRIES,
  getPageReviewState,
  listPageHistory,
} from '@/lib/reviews/service';
import type { HistoryEntry } from '@/lib/reviews/service';
import { dayKey, groupHistory } from '@/lib/reviews/timeline';
import { getSessionContext } from '@/lib/session';
import {
  spaceHref,
  spacePageChangesHref,
  spacePageHistoryHref,
  spacePageHref,
  spacePageVersionHref,
} from '@/lib/spaces/urls';
import { formatDateTime } from '@/lib/utils';
import { getWhen } from '@/lib/when';
import { assertSameWorkspace } from '@/lib/workspace';
import { findPage, findSpaceByKey } from '@/lib/spaces/visibility';

export const dynamic = 'force-dynamic';

type Props = {
  params: Promise<{ key: string; id: string }>;
  searchParams: Promise<{ show?: string; before?: string }>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const link = 'tlink inline-flex items-center max-sm:min-h-11';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('reviews');
  return { title: t('historyTitle') };
}

function toNumber(value: string | undefined): number | undefined {
  return value !== undefined && /^\d{1,9}$/.test(value) ? Number(value) : undefined;
}

function LineCount({ added, removed, label }: { added: number | null; removed: number | null; label: string }) {
  // A move or a new title changes no lines, and says so in its own words.
  if (added === null || removed === null || added + removed === 0) return null;
  return (
    <span className="font-mono text-sm tabular-nums" title={label}>
      <span aria-hidden>
        <span className="text-success">+{added}</span> <span className="text-destructive">−{removed}</span>
      </span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

const Chip = ({ children }: { children: React.ReactNode }) => <span className="text-sm text-muted-foreground">{children}</span>;

/**
 * Every version of a page, by day: who wrote it, how much changed and why, with
 * any two of them a form post away from being compared.
 */
export default async function PageHistoryPage({ params, searchParams }: Props) {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }
  const { key, id } = await params;
  if (!UUID.test(id)) notFound();
  const space = await findSpaceByKey(session, key);
  if (!space) notFound();
  const page = await findPage(session, id);
  if (!page || page.spaceId !== space.id) notFound();
  assertSameWorkspace(session.workspace.id, page.workspaceId);

  const query = await searchParams;
  const before = toNumber(query.before);
  const show = Math.min(Math.max(toNumber(query.show) ?? HISTORY_PAGE_SIZE, 1), MAX_HISTORY_ENTRIES);

  const [t, format, timeZone, history, state] = await Promise.all([
    getTranslations('reviews'),
    getFormatter(),
    getTimeZone(),
    listPageHistory(session.workspace.id, page.id, { before, limit: show }),
    getPageReviewState(session.workspace.id, page.id),
  ]);
  const [ts, when] = await Promise.all([getTranslations('spaces'), getWhen()]);
  const { entries } = history;
  const days = groupHistory(entries, timeZone);
  const now = new Date();
  const today = dayKey(now, timeZone);
  const yesterday = dayKey(new Date(now.getTime() - 86_400_000), timeZone);
  const thisYear = today.slice(0, 4);
  const dayTitle = (day: string, date: Date) =>
    day === today
      ? t('today')
      : day === yesterday
        ? t('yesterday')
        : format.dateTime(date, {
            day: 'numeric',
            month: 'long',
            ...(day.startsWith(thisYear) ? {} : { year: 'numeric' }),
          });
  const time = (date: Date) => format.dateTime(date, { hour: '2-digit', minute: '2-digit' });

  // Compared by default: the newest version with the one before it.
  const newest = entries[0]?.version ?? page.version;
  const defaultFrom = entries[1]?.version ?? newest;
  const base = spacePageHistoryHref(space.key, page.id);
  const oldest = entries.at(-1)?.version;
  const moreHref =
    show < MAX_HISTORY_ENTRIES
      ? `${base}?show=${Math.min(show + HISTORY_PAGE_SIZE, MAX_HISTORY_ENTRIES)}${before === undefined ? '' : `&before=${before}`}`
      : `${base}?before=${oldest}`;

  const origin = (entry: HistoryEntry): string | null => {
    if (entry.restoredFrom !== null) {
      return entry.origin === 'reverted'
        ? t('originReverted', { version: entry.restoredFrom })
        : t('originRestored', { version: entry.restoredFrom });
    }
    if (entry.origin === 'import') {
      return entry.writtenAt ? t('originImportWritten', { date: when(entry.writtenAt, { dayOnly: true }) }) : t('originImport');
    }
    if (entry.version === 1) return t('originCreated');
    return entry.origin === 'autosave' ? t('originAutosave') : null;
  };

  const row = (entry: HistoryEntry) => {
    const made = origin(entry);
    return (
      <div key={entry.version} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 border-b border-border py-3">
        <span className="flex items-start gap-1">
          {(['from', 'to'] as const).map((name) => (
            <label key={name} className="grid size-7 cursor-pointer max-sm:size-9 place-items-center hover:bg-secondary">
              <input
                type="radio"
                name={name}
                value={entry.version}
                defaultChecked={entry.version === (name === 'from' ? defaultFrom : newest)}
                aria-label={t(name === 'from' ? 'chooseFrom' : 'chooseTo', { version: entry.version })}
                className="size-4 accent-primary"
              />
            </label>
          ))}
        </span>
        <div className="grid min-w-0 gap-1">
          <div className="flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-semibold tabular-nums">{t('versionShort', { version: entry.version })}</span>
            <span className="min-w-0 break-words">
              <Who type={entry.author.type} id={entry.author.id} name={entry.author.label} className="text-base text-foreground" />
              {entry.contributors.length > 0 ? (
                <span className="text-muted-foreground"> {t('withOthers', { names: entry.contributors.join(', ') })}</span>
              ) : null}
            </span>
            <time
              dateTime={entry.createdAt.toISOString()}
              title={formatDateTime(format, entry.createdAt) ?? undefined}
              className="text-sm text-muted-foreground"
            >
              {time(entry.createdAt)}
            </time>
            <LineCount
              added={entry.added}
              removed={entry.removed}
              label={t('linesChanged', { added: entry.added ?? 0, removed: entry.removed ?? 0 })}
            />
            {entry.version === page.version ? <Chip>{t('currentVersion')}</Chip> : null}
            {made ? <Chip>{made}</Chip> : null}
            <ReviewStatusBadge
              status={entry.status}
              label={entry.status === 'none' ? '' : t(`status.${entry.status}`)}
            />
            <span className="flex gap-3 text-sm sm:ml-auto">
              <Link
                href={spacePageChangesHref(space.key, page.id, { from: entry.version - 1, to: entry.version })}
                className={link}
              >
                {t('whatChanged')}
              </Link>
              <Link href={spacePageVersionHref(space.key, page.id, entry.version)} className={link}>
                {t('openVersion')}
              </Link>
            </span>
          </div>
          {entry.note ? <p className="break-words">{entry.note}</p> : null}
          {entry.movedFrom && entry.path ? (
            <p className="break-all font-mono text-sm text-muted-foreground">
              {t('movedFromTo', { from: entry.movedFrom, to: entry.path })}
            </p>
          ) : null}
        </div>
      </div>
    );
  };

  const run = (group: HistoryEntry[]) => {
    const last = group[0]!;
    const first = group.at(-1)!;
    const counted = group.every((entry) => entry.added !== null && entry.removed !== null);
    const added = counted ? group.reduce((sum, entry) => sum + (entry.added ?? 0), 0) : null;
    const removed = counted ? group.reduce((sum, entry) => sum + (entry.removed ?? 0), 0) : null;
    return (
      <details key={last.version} open={group.some((entry) => entry.version === newest || entry.version === defaultFrom)}>
        <summary className="cursor-pointer border-b border-border py-3 hover:bg-secondary">
          <span className="ml-1 inline-flex max-w-[calc(100%-2rem)] flex-wrap items-center gap-x-3 gap-y-1 align-middle">
            <span className="font-semibold tabular-nums">
              {t('runTitle', { count: group.length, from: first.version, to: last.version })}
            </span>
            <Who type={last.author.type} name={last.author.label} className="text-base text-foreground" />
            <span className="text-sm text-muted-foreground">
              {time(first.createdAt) === time(last.createdAt)
                ? time(last.createdAt)
                : `${time(first.createdAt)}–${time(last.createdAt)}`}
            </span>
            <LineCount added={added} removed={removed} label={t('linesChanged', { added: added ?? 0, removed: removed ?? 0 })} />
          </span>
        </summary>
        <div className="border-l-2 border-foreground pl-3">
          <p className="py-2 text-sm">
            <Link
              href={spacePageChangesHref(space.key, page.id, { from: first.version - 1, to: last.version })}
              className={link}
            >
              {t('runCompare')}: {t('versionRange', { from: first.version - 1, to: last.version })}
            </Link>
          </p>
          <div>{group.map(row)}</div>
        </div>
      </details>
    );
  };

  return (
    <div>
      <PageHead
        title={t('historyTitle')}
        size="h1m"
        crumbsLabel={ts('breadcrumbLabel')}
        crumbs={[
          { label: space.name, href: spaceHref(space.key) },
          { label: page.title, href: spacePageHref(space.key, page.id) },
          { label: t('historyTitle') },
        ]}
        lead={entries.length > 1 ? t('historyIntro') : undefined}
      >
        {state.pending ? (
          <p className="mt-4">
            <Link href={spacePageChangesHref(space.key, page.id)} className="alink">
              {t('pendingBanner', { count: state.pendingRevisions.length })}
            </Link>
          </p>
        ) : null}
      </PageHead>

      <form action={spacePageChangesHref(space.key, page.id)} className="grid grid-cols-[minmax(0,1fr)] gap-8">
        {entries.length > 1 ? (
          <div className="sticky top-0 z-10 flex items-center gap-4 border-b border-border bg-background py-2">
            <span aria-hidden className="flex gap-1 text-sm text-muted-foreground">
              <span>{t('columnFrom')}</span>→<span>{t('columnTo')}</span>
            </span>
            <Button type="submit" size="sm">
              {t('compareSelected')}
            </Button>
          </div>
        ) : null}
        {days.map((day) => (
          <section key={day.day} className="grid grid-cols-[minmax(0,1fr)] gap-2">
            <h2 className="sec-title">{dayTitle(day.day, day.first)}</h2>
            <div className="border-t-2 border-foreground">
              {day.groups.map((group) => (group.length > 1 ? run(group) : row(group[0]!)))}
            </div>
          </section>
        ))}
      </form>

      {history.more || before !== undefined ? (
        <p className="mt-6 flex flex-wrap gap-4 text-sm">
          {history.more ? (
            <Link href={moreHref} scroll={false} className={link}>
              {t('showMore')}
            </Link>
          ) : null}
          {before !== undefined ? (
            <Link href={base} className={link}>
              {t('newest')}
            </Link>
          ) : null}
        </p>
      ) : null}

      {state.reviews.length > 0 ? (
        <Section className="mt-12" title={t('decisionsHeading')}>
          <ul className="rows">
            {state.reviews.map((review) => (
              <li key={review.id} className="row">
                <div className="grid min-w-0 gap-1">
                  <span>
                    {review.decision === 'accepted'
                      ? t('decisionAcceptedBy', { name: review.reviewerLabel })
                      : t('decisionRevertedBy', { name: review.reviewerLabel })}
                    ,{' '}
                    <Link href={spacePageChangesHref(space.key, page.id, { from: review.fromVersion, to: review.toVersion })} className={link}>
                      {t('versionRange', { from: review.fromVersion, to: review.toVersion })}
                    </Link>
                  </span>
                  {review.note ? <span className="whitespace-pre-wrap text-muted-foreground">{review.note}</span> : null}
                </div>
                <span className="shrink-0 text-sm text-muted-foreground">{when(review.createdAt)}</span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
    </div>
  );
}
