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

export async function ReleaseBadge({ status }: { status: ReleaseStatus }) {
  const t = await getTranslations('development');
  return (
    <span
      className={cn(
        'whitespace-nowrap rounded-(--radius-base) border px-1.5 py-0.5 text-xs',
        status === 'ready' || status === 'shipped'
          ? 'border-success text-success'
          : status === 'blocked'
            ? 'border-warning text-warning'
            : 'border-border text-muted-foreground',
      )}
    >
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

export function MergedBar({ merged, total, label }: { merged: number; total: number; label: string }) {
  return (
    <span className="flex items-center gap-2 text-xs text-muted-foreground">
      <span aria-hidden className="h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-muted">
        <span className="block h-full rounded-full bg-success" style={{ width: `${total === 0 ? 0 : (merged / total) * 100}%` }} />
      </span>
      {label}
    </span>
  );
}
