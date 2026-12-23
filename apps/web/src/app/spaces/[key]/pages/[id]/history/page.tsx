import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTimeZone, getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { ActorName } from '@/components/actor-name';
import { ReviewStatusBadge } from '@/components/review-status-badge';
import { Button } from '@/components/ui/button';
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
  spacePageChangesHref,
  spacePageHistoryHref,
  spacePageHref,
  spacePageVersionHref,
} from '@/lib/spaces/urls';
import { formatDateTime } from '@/lib/utils';
import { assertSameWorkspace } from '@/lib/workspace';
import { findPage, findSpaceByKey } from '@/lib/spaces/visibility';

export const dynamic = 'force-dynamic';

type Props = {
  params: Promise<{ key: string; id: string }>;
  searchParams: Promise<{ show?: string; before?: string }>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const link = 'underline underline-offset-2';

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
    <span className="font-mono text-xs tabular-nums" title={label}>
      <span aria-hidden>
        <span className="text-success">+{added}</span> <span className="text-destructive">−{removed}</span>
      </span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

const Chip = ({ children }: { children: React.ReactNode }) => (
  <span className="rounded-full border border-border px-2 py-px text-xs text-muted-foreground">{children}</span>
);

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
  const authorOf = (entry: HistoryEntry) =>
    entry.author.type === 'agent' ? t('byAgent', { name: entry.author.label }) : t('byPerson', { name: entry.author.label });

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
    if (entry.origin === 'import') return t('originImport');
    if (entry.version === 1) return t('originCreated');
    return entry.origin === 'autosave' ? t('originAutosave') : null;
  };

  const row = (entry: HistoryEntry) => {
    const made = origin(entry);
    return (
      <div key={entry.version} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 px-3 py-2.5 text-sm sm:px-4">
        <span className="flex items-start gap-1">
          {(['from', 'to'] as const).map((name) => (
            <label key={name} className="grid size-7 cursor-pointer max-sm:size-9 place-items-center rounded-full hover:bg-secondary">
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
            <span className="font-medium tabular-nums">{t('versionShort', { version: entry.version })}</span>
            <span className="min-w-0 break-words">
              <ActorName type={entry.author.type} id={entry.author.id}>
                {authorOf(entry)}
              </ActorName>
              {entry.contributors.length > 0 ? (
                <span className="text-muted-foreground"> {t('withOthers', { names: entry.contributors.join(', ') })}</span>
              ) : null}
            </span>
            <time
              dateTime={entry.createdAt.toISOString()}
              title={formatDateTime(format, entry.createdAt) ?? undefined}
              className="text-xs text-muted-foreground"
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
            <span className="flex gap-3 text-xs sm:ml-auto">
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
            <p className="break-all font-mono text-xs text-muted-foreground">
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
        <summary className="cursor-pointer px-3 py-2.5 text-sm hover:bg-secondary/60 sm:px-4">
          <span className="ml-1 inline-flex max-w-[calc(100%-2rem)] flex-wrap items-center gap-x-3 gap-y-1 align-middle">
            <span className="font-medium tabular-nums">
              {t('runTitle', { count: group.length, from: first.version, to: last.version })}
            </span>
            <span>{authorOf(last)}</span>
            <span className="text-xs text-muted-foreground">
              {time(first.createdAt) === time(last.createdAt)
                ? time(last.createdAt)
                : `${time(first.createdAt)}–${time(last.createdAt)}`}
            </span>
            <LineCount added={added} removed={removed} label={t('linesChanged', { added: added ?? 0, removed: removed ?? 0 })} />
          </span>
        </summary>
        <div className="border-t border-border bg-muted/40">
          <p className="px-4 pt-2 text-xs">
            <Link
              href={spacePageChangesHref(space.key, page.id, { from: first.version - 1, to: last.version })}
              className={link}
            >
              {t('runCompare')}: {t('versionRange', { from: first.version - 1, to: last.version })}
            </Link>
          </p>
          <div className="divide-y divide-border">{group.map(row)}</div>
        </div>
      </details>
    );
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <div className="grid gap-2">
        <p className="text-xs text-muted-foreground">
          <Link href={spacePageHref(space.key, page.id)} className={link}>
            {page.title}
          </Link>
        </p>
        <h1 className="text-2xl font-semibold tracking-tight">{t('historyTitle')}</h1>
        {state.pending ? (
          <p className="text-sm">
            <Link href={spacePageChangesHref(space.key, page.id)} className={link}>
              {t('pendingBanner', { count: state.pendingRevisions.length })}
            </Link>
          </p>
        ) : null}
        {entries.length > 1 ? <p className="text-sm text-muted-foreground">{t('historyIntro')}</p> : null}
      </div>

      <form action={spacePageChangesHref(space.key, page.id)} className="grid grid-cols-[minmax(0,1fr)] gap-5">
        {entries.length > 1 ? (
          <div className="sticky top-0 z-10 flex items-center gap-4 border-b border-border bg-background py-2">
            <span aria-hidden className="flex gap-1 pl-3 text-xs text-muted-foreground sm:pl-4">
              <span>{t('columnFrom')}</span>→<span>{t('columnTo')}</span>
            </span>
            <Button type="submit" size="sm">
              {t('compareSelected')}
            </Button>
          </div>
        ) : null}
        {days.map((day) => (
          <section key={day.day} className="grid grid-cols-[minmax(0,1fr)] gap-2">
            <h2 className="text-sm font-semibold">{dayTitle(day.day, day.first)}</h2>
            <div className="divide-y divide-border overflow-hidden rounded-(--radius-base) border border-border bg-card">
              {day.groups.map((group) => (group.length > 1 ? run(group) : row(group[0]!)))}
            </div>
          </section>
        ))}
      </form>

      {history.more || before !== undefined ? (
        <p className="flex flex-wrap gap-4 text-sm">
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
        <section className="grid gap-2">
          <h2 className="text-sm font-semibold">{t('decisionsHeading')}</h2>
          <ul className="grid gap-2 text-sm">
            {state.reviews.map((review) => (
              <li key={review.id} className="grid gap-0.5">
                <span>
                  <Link
                    href={spacePageChangesHref(space.key, page.id, {
                      from: review.fromVersion,
                      to: review.toVersion,
                    })}
                    className={link}
                  >
                    {t('versionRange', { from: review.fromVersion, to: review.toVersion })}
                  </Link>
                  {' — '}
                  {review.decision === 'accepted'
                    ? t('decisionAcceptedBy', { name: review.reviewerLabel })
                    : t('decisionRevertedBy', { name: review.reviewerLabel })}
                  <span className="text-muted-foreground">
                    {' · '}
                    {formatDateTime(format, review.createdAt)}
                  </span>
                </span>
                {review.note ? (
                  <span className="whitespace-pre-wrap text-muted-foreground">{review.note}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
