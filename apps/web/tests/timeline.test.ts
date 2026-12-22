import { describe, expect, it } from 'vitest';

import { groupHistory } from '@/lib/reviews/timeline';
import type { TimelineEntry } from '@/lib/reviews/timeline';
import { readTimeZone } from '@/lib/view/prefs';

const entry = (version: number, at: string, extra: Partial<TimelineEntry> = {}): TimelineEntry => ({
  version,
  createdAt: new Date(at),
  author: { type: 'user', id: 'a' },
  status: 'none',
  note: null,
  movedFrom: null,
  restoredFrom: null,
  ...extra,
});
const shape = (entries: TimelineEntry[], zone = 'UTC') =>
  groupHistory(entries, zone).map((day) => [day.day, day.groups.map((group) => group.map((one) => one.version))]);

describe('groupHistory', () => {
  it('folds three or more quick saves by one author and leaves two alone', () => {
    expect(
      shape([
        entry(7, '2026-03-02T12:40:00Z'),
        entry(6, '2026-03-02T12:20:00Z'),
        entry(5, '2026-03-02T12:00:00Z'),
        entry(4, '2026-03-02T10:00:00Z'),
        entry(3, '2026-03-02T09:50:00Z'),
      ]),
    ).toEqual([['2026-03-02', [[7, 6, 5], [4], [3]]]]);
  });

  it('keeps a described, moved or restored version, and somebody else’s, on its own line', () => {
    const at = '2026-03-02T12:00:00Z';
    expect(
      shape([
        entry(9, at),
        entry(8, at, { note: 'why' }),
        entry(7, at),
        entry(6, at, { author: { type: 'agent', id: 'b' } }),
        entry(5, at),
        entry(4, at, { restoredFrom: 1 }),
        entry(3, at),
        entry(2, at, { movedFrom: '/old' }),
      ]),
    ).toEqual([['2026-03-02', [[9], [8], [7], [6], [5], [4], [3], [2]]]]);
  });

  it('splits days where the reader’s midnight is', () => {
    const entries = [entry(2, '2026-03-02T22:30:00Z'), entry(1, '2026-03-02T20:30:00Z')];
    expect(shape(entries)).toEqual([['2026-03-02', [[2], [1]]]]);
    expect(shape(entries, 'Europe/Belgrade')).toEqual([['2026-03-02', [[2], [1]]]]);
    expect(shape(entries, 'Europe/Moscow')).toEqual([['2026-03-03', [[2]]], ['2026-03-02', [[1]]]]);
  });
});

describe('readTimeZone', () => {
  it('takes a zone and nothing else', () => {
    expect(readTimeZone('Europe/Moscow')).toBe('Europe/Moscow');
    const own = readTimeZone(undefined);
    expect(readTimeZone('Mars/Olympus')).toBe(own);
    expect(readTimeZone('<script>')).toBe(own);
    expect(readTimeZone('A'.repeat(500))).toBe(own);
  });
});
