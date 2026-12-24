import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { AUDIT_GROUPS, csvCell } from '@/lib/audit-groups';
import { startOfDay } from '@/lib/days';
import en from '../messages/en.json';
import ru from '../messages/ru.json';

const prefixes = Object.values(AUDIT_GROUPS).flat();
/** Names of the same shape that are not actions of the log. */
const OTHER = new Set(['comment.new', 'comment.reply', 'file.version']);

function* sources(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* sources(full);
    else if (/\.tsx?$/.test(entry.name)) yield readFileSync(full, 'utf8');
  }
}

describe('the audit log for people', () => {
  it('has a name for every action the code records, in both languages', () => {
    const found = new Set<string>();
    const pattern = new RegExp(`'((?:${prefixes.join('|')})\\.[a-z_]+)'`, 'g');
    for (const text of sources(path.join(__dirname, '../src'))) {
      for (const match of text.matchAll(pattern)) if (!OTHER.has(match[1]!)) found.add(match[1]!.replace('.', '_'));
    }
    expect(found.size).toBeGreaterThan(80);
    expect([...found].filter((key) => !(key in en.audit.actions) || !(key in ru.audit.actions))).toEqual([]);
  });

  it('puts every action it names into a group', () => {
    const lost = Object.keys(en.audit.actions).filter((key) => !prefixes.some((prefix) => key.startsWith(`${prefix}_`)));
    expect(lost).toEqual([]);
  });

  it('writes CSV cells a spreadsheet cannot run', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a "b", c')).toBe('"a ""b"", c"');
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvCell('-1')).toBe("'-1");
  });
});

describe('startOfDay', () => {
  it('is midnight in the zone of the reader', () => {
    expect(startOfDay('2026-12-24', 'Europe/Belgrade')?.toISOString()).toBe('2026-12-23T23:00:00.000Z');
    expect(startOfDay('2026-12-24', 'America/New_York', 1)?.toISOString()).toBe('2026-12-25T05:00:00.000Z');
    // The clocks change that night.
    expect(startOfDay('2026-03-29', 'Europe/Belgrade', 1)?.toISOString()).toBe('2026-03-29T22:00:00.000Z');
  });

  it('is null for what is not a day', () => {
    for (const value of [undefined, '', '2026-02-30', '24.12.2026', '2026-13-01']) expect(startOfDay(value, 'UTC')).toBeNull();
  });
});
