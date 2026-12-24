import { getLocale, getTimeZone } from 'next-intl/server';

export interface WhenOptions {
  locale: string;
  timeZone: string;
  now: Date;
  /** Leaves out the hour of a day that is not today. */
  dayOnly?: boolean;
}

/** The number of the day in the reader's zone, so that "yesterday" is theirs. */
function dayNumber(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
  return Math.floor(Date.parse(`${parts}T00:00:00Z`) / 86_400_000);
}

/**
 * When something happened, as short as it can be said: the hour today,
 * "yesterday, 18:20", then the date, with the year only when it is another one.
 */
export function formatWhen(value: Date | string, { locale, timeZone, now, dayOnly = false }: WhenOptions): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '—';
  const time = new Intl.DateTimeFormat(locale, { timeZone, timeStyle: 'short' }).format(date);
  const ago = dayNumber(now, timeZone) - dayNumber(date, timeZone);
  if (ago === 0) return time;
  if (ago === 1) {
    const yesterday = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-1, 'day');
    return dayOnly ? yesterday : `${yesterday}, ${time}`;
  }
  const year = (at: Date) => new Intl.DateTimeFormat('en', { timeZone, year: 'numeric' }).format(at);
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    day: 'numeric',
    month: 'short',
    ...(year(date) === year(now) ? {} : { year: 'numeric' }),
  }).format(date);
}

/** The same with the reader's language and zone already in it. */
export async function getWhen(): Promise<(value: Date | string, options?: { dayOnly?: boolean }) => string> {
  const [locale, timeZone] = await Promise.all([getLocale(), getTimeZone()]);
  const now = new Date();
  return (value, options) => formatWhen(value, { locale, timeZone, now, ...options });
}
