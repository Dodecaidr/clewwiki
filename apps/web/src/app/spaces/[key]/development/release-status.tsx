import { getFormatter, getTranslations } from 'next-intl/server';

import type { ReleaseRecord } from '@/lib/development/service';
import { cn } from '@/lib/utils';

export type ReleaseStatus = 'empty' | 'ready' | 'blocked' | 'shipped' | 'cancelled';

/** Worked out from the release and its streams rather than stored, so it cannot disagree with them. */
export function releaseStatus(release: ReleaseRecord, streams: number, missing: number): ReleaseStatus {
  if (release.cancelledAt !== null) return 'cancelled';
  if (release.state === 'shipped') return 'shipped';
  if (streams === 0) return 'empty';
  return missing === 0 ? 'ready' : 'blocked';
}

/** Said in words and weight; the bar beside it shows how much is left. */
export async function ReleaseBadge({ status }: { status: ReleaseStatus }) {
  const t = await getTranslations('development');
  return (
    <span className={cn('whitespace-nowrap font-semibold', (status === 'empty' || status === 'cancelled') && 'text-muted-foreground')}>
      {t(`status_${status}`)}
    </span>
  );
}

/** The due date with how far off it is, counted in UTC days, like the date itself. */
export async function dueLabel(dueOn: string | null): Promise<{ text: string; late: boolean }> {
  const t = await getTranslations('development');
  if (dueOn === null) return { text: t('noDue'), late: false };
  const format = await getFormatter();
  const day = new Date(`${dueOn}T00:00:00Z`);
  const date = format.dateTime(day, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const days = Math.round((day.getTime() - today.getTime()) / 86_400_000);
  if (days < 0) return { text: t('dueLate', { date }), late: true };
  if (days === 0) return { text: t('dueToday', { date }), late: false };
  return { text: t('dueIn', { date, when: format.relativeTime(day, { now: today, unit: 'day' }) }), late: false };
}

/** One piece per line of work: filled when it is in the main branch. */
export function MergedBar({ merged, total, className }: { merged: number; total: number; className?: string }) {
  if (total === 0) return null;
  if (total > 24) {
    return (
      <span aria-hidden className={cn('block h-2.5 border border-foreground', className)}>
        <span className="block h-full bg-foreground" style={{ width: `${(merged / total) * 100}%` }} />
      </span>
    );
  }
  return (
    <span aria-hidden className={cn('flex h-2.5 gap-1', className)}>
      {Array.from({ length: total }, (_, index) => (
        <span key={index} className={cn('min-w-0 flex-1 border border-foreground', index < merged && 'bg-foreground')} />
      ))}
    </span>
  );
}
