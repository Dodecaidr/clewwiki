/**
 * The moment a calendar day starts in a zone, for `YYYY-MM-DD` as a date field
 * sends it; `plus` counts days on. Null for anything that is not a day.
 */
export function startOfDay(value: string | undefined, timeZone: string, plus = 0): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? '');
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const plain = new Date(Date.UTC(year, month - 1, day));
  if (plain.getUTCMonth() !== month - 1 || plain.getUTCDate() !== day) return null;
  const wall = Date.UTC(year, month - 1, day + plus);
  // How far the zone is from UTC depends on the moment, so it is read twice:
  // the first guess can fall on the other side of a clock change.
  let at = wall;
  for (let pass = 0; pass < 2; pass += 1) at = wall - offsetAt(at, timeZone);
  return new Date(at);
}

function offsetAt(at: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(at);
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return Date.UTC(read('year'), read('month') - 1, read('day'), read('hour'), read('minute'), read('second')) - Math.floor(at / 1000) * 1000;
}
