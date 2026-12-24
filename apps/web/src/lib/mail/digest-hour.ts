/** The hour of the day the messages go out, by the server's clock; null when switched off. */
export function readDigestHour(env: Record<string, string | undefined> = process.env): number | null {
  const value = env.MAIL_DIGEST_HOUR?.trim().toLowerCase() ?? '';
  if (value === '') return 8;
  if (value === 'off') return null;
  const hour = Number(value);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    throw new Error('Environment variable MAIL_DIGEST_HOUR must be an hour from 0 to 23, or off');
  }
  return hour;
}

/** The latest time the messages were due. */
export function lastDue(now: Date, hour: number): Date {
  const due = new Date(now);
  due.setHours(hour, 0, 0, 0);
  if (due.getTime() > now.getTime()) due.setDate(due.getDate() - 1);
  return due;
}
