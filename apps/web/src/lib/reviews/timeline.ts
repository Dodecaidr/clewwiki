/**
 * Lays a page's history out for reading: by day, with runs of quick saves by
 * one author folded into a single line. Pure, so the rules can be tested
 * without a database.
 */
export interface TimelineEntry {
  version: number;
  createdAt: Date;
  author: { type: string; id: string };
  status: string;
  note: string | null;
  movedFrom: string | null;
  restoredFrom: number | null;
}

export interface TimelineDay<T> {
  /** `2026-12-22` in the reader's time zone. */
  day: string;
  first: Date;
  /** One entry, or a run of saves to fold. Newest first, as given. */
  groups: T[][];
}

const RUN_GAP_MS = 30 * 60_000;
/** Two saves in a row are quicker to read as two lines. */
const RUN_MIN = 3;

export function dayKey(date: Date, timeZone: string): string {
  // The Swedish format is the ISO one.
  return new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short' }).format(date);
}

/** A version somebody described, moved or restored is worth its own line. */
const isPlain = (entry: TimelineEntry) =>
  entry.note === null && entry.movedFrom === null && entry.restoredFrom === null && entry.version > 1;

function continues(newer: TimelineEntry, older: TimelineEntry): boolean {
  return (
    isPlain(newer) &&
    isPlain(older) &&
    newer.author.type === older.author.type &&
    newer.author.id === older.author.id &&
    newer.status === older.status &&
    newer.createdAt.getTime() - older.createdAt.getTime() <= RUN_GAP_MS
  );
}

export function groupHistory<T extends TimelineEntry>(entries: readonly T[], timeZone: string): TimelineDay<T>[] {
  const days: TimelineDay<T>[] = [];
  for (const entry of entries) {
    const key = dayKey(entry.createdAt, timeZone);
    let day = days.at(-1);
    if (!day || day.day !== key) {
      day = { day: key, first: entry.createdAt, groups: [] };
      days.push(day);
    }
    const run = day.groups.at(-1);
    if (run && continues(run.at(-1)!, entry)) run.push(entry);
    else day.groups.push([entry]);
  }
  for (const day of days) {
    day.groups = day.groups.flatMap((run) => (run.length >= RUN_MIN ? [run] : run.map((entry) => [entry])));
  }
  return days;
}
