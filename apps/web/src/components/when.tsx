import { getFormatter } from 'next-intl/server';

import { formatDateTime } from '@/lib/utils';
import { getWhen } from '@/lib/when';

/** A short date; the full one is a pointer or a screen reader away. */
export async function When({ at, dayOnly }: { at: Date | string; dayOnly?: boolean }) {
  const [when, format] = await Promise.all([getWhen(), getFormatter()]);
  return (
    <time dateTime={new Date(at).toISOString()} title={formatDateTime(format, at) ?? undefined}>
      {when(at, { dayOnly })}
    </time>
  );
}
