import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { renderMarkdown } from '@/lib/pages/markdown';
import { sectionDepth, SectionTracker, splitSections } from '@/lib/pages/sections';
import { initials } from '@/lib/people/initials';
import { formatWhen } from '@/lib/when';

const day = (n: number) => new Date(Date.UTC(2026, 0, n));
const version = (id: string, n: number, body: string) => ({ type: 'user' as const, id, at: day(n), body });

describe('cutting a page into sections', () => {
  it('cuts at the first depth used more than once', () => {
    expect(sectionDepth('# Title\n\n## One\n\n## Two\n\n### Deep')).toBe(2);
    expect(sectionDepth('### Only')).toBe(3);
    expect(sectionDepth('No headings at all')).toBe(2);
  });

  it('does not take a comment inside a code block for a heading', () => {
    const body = '## One\n\n```sh\n# not a heading\n```\n\n~~~\n```\n## nor this\n~~~\n\n## Two';
    expect(splitSections(body, 2).map(({ heading, line }) => [heading, line])).toEqual([
      ['One', 1],
      ['Two', 12],
    ]);
  });

  it('tells apart sections with the same heading and reads CRLF', () => {
    const parts = splitSections('## Step\r\na\r\n## Step\r\nb', 2);
    expect(parts.map(({ nth, text }) => [nth, text])).toEqual([
      [0, '## Step\na'],
      [1, '## Step\nb'],
    ]);
  });
});

describe('who changed a section last', () => {
  it('names the author of the version that brought its present text', () => {
    const now = '## One\n\nnew\n\n## Two\n\nold';
    const tracker = new SectionTracker(now, 2);
    tracker.read(version('carol', 3, now));
    tracker.read(version('bob', 2, '## One\n\nnew\n\n## Two\n\nold\n\n## Three'));
    tracker.read(version('alice', 1, '## One\n\nfirst\n\n## Two\n\nold'));
    tracker.finish();
    expect(tracker.settled).toBe(true);
    expect(tracker.authors.get(1)?.id).toBe('bob');
    expect(tracker.authors.get(5)?.id).toBe('alice');
  });

  it('gives a restored section to whoever restored it', () => {
    const tracker = new SectionTracker('## One\n\na', 2);
    tracker.read(version('restorer', 3, '## One\n\na'));
    tracker.read(version('editor', 2, '## One\n\nb'));
    expect(tracker.authors.get(1)?.id).toBe('restorer');
  });
});

describe('the page laid out in sections', () => {
  const body = 'Lead.\n\n## One\n\n| a |\n| --- |\n| b |\n\n## Two\n\n### Deeper\n\ntext';
  const layout = { depth: 2, bylines: new Map([[3, { type: 'agent' as const, mark: 'A', text: '<b>bot</b>, today' }]]) };

  it('puts each heading with its author beside its text', async () => {
    const html = await renderMarkdown(body, {}, undefined, null, null, undefined, layout);
    expect(html.match(/<section class="sec">/g)).toHaveLength(2);
    expect(html).toContain('sec-lead');
    expect(html).toContain('knot knot-agent');
    expect(html).toContain('<div class="table-scroll"><table>');
    // A deeper heading stays inside its section.
    expect(html).toMatch(/<div class="sec-main">\s*<h3/);
  });

  it('writes the author as text, not as markup', async () => {
    const html = await renderMarkdown(body, {}, undefined, null, null, undefined, layout);
    expect(html).not.toContain('<b>bot');
    expect(html).toContain('&#x3C;b>bot');
  });

  it('leaves the export and the preview flat', async () => {
    expect(await renderMarkdown(body)).not.toContain('class="sec');
  });
});

describe('when something happened', () => {
  const at = (value: string, options = {}) =>
    formatWhen(value, { locale: 'en-GB', timeZone: 'Europe/Berlin', now: new Date('2026-12-24T10:00:00Z'), ...options });

  it('says the hour today, "yesterday" before that, then the date', () => {
    expect(at('2026-12-24T08:05:00Z')).toBe('09:05');
    expect(at('2026-12-23T08:05:00Z')).toBe('yesterday, 09:05');
    expect(at('2026-12-23T08:05:00Z', { dayOnly: true })).toBe('yesterday');
    expect(at('2026-12-03T08:05:00Z')).toBe('3 Dec');
    expect(at('2025-12-03T08:05:00Z')).toBe('3 Dec 2025');
  });

  it("counts days in the reader's zone", () => {
    // Half past midnight in Berlin is still the evening before in UTC.
    expect(at('2026-12-23T23:30:00Z')).toBe('00:30');
  });

  it('does not fail on a broken date', () => {
    expect(at('never')).toBe('—');
  });
});

describe('initials', () => {
  it('takes one or two letters, whatever the name is written in', () => {
    expect(initials('dana lee young')).toBe('DL');
    expect(initials('Ольга')).toBe('О');
    expect(initials('  ')).toBe('?');
  });
});
