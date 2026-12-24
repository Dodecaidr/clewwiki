import { describe, expect, it } from 'vitest';

import { computeContentHash } from '@/lib/pages/content';
import { findSection, locateSections, replaceSection } from '@/lib/pages/section-edit';

const BODY = [
  '# Payments',
  '',
  'Intro.',
  '',
  '## Refunds',
  '',
  'Old text.',
  '',
  '### Partial refunds',
  '',
  '```sh',
  '# not a heading',
  '```',
  '',
  '',
  '## [Limits](/spaces/PAY) and `fees`',
  '',
  'Limits.',
  '',
  '## Refunds',
  '',
  'Second.',
  '',
].join('\n');

const write = (id: string, text: string, body = BODY) => replaceSection(body, id, findSection(body, id).hash, text).body;

describe('a section by itself', () => {
  it('is named by its heading and carries its subsections', () => {
    expect(locateSections(BODY).map((section) => section.id)).toEqual([
      'payments',
      'refunds',
      'partial-refunds',
      'limits-and-fees',
      'refunds-2',
    ]);
    const refunds = findSection(BODY, 'refunds');
    expect(refunds.text.startsWith('## Refunds\n\nOld text.')).toBe(true);
    expect(refunds.text.endsWith('```')).toBe(true);
    expect(refunds.hash).toBe(computeContentHash(refunds.text));
  });

  it('takes a line of any length in its stride', () => {
    const started = performance.now();
    for (const line of [`# a${' '.repeat(900_000)}b`, `# ${'# '.repeat(450_000)}x`, `${'`'.repeat(900_000)} x\``, `# ${'['.repeat(900_000)}`]) {
      locateSections(`${line}\n\n## End\n`);
    }
    expect(performance.now() - started).toBeLessThan(2_000);
    expect(locateSections('# a #\n## b#\n### c ##  \n#\n#x\n# #\n#### \\# d').map((section) => section.heading)).toEqual(['a', 'b#', 'c', '\\# d']);
  });

  it('is not left without a heading', () => {
    expect(() => write('refunds', '##\nText')).toThrow('starts with its heading');
  });

  it('is replaced without touching anything around it', () => {
    const next = write('refunds', '## Returns\n\nNew text.\n\n');
    expect(next).toBe(BODY.replace(findSection(BODY, 'refunds').text, '## Returns\n\nNew text.'));
    expect(write('refunds-2', '## Refunds\n\nThird.')).toBe(BODY.replace('Second.', 'Third.'));
  });

  it('writes back what it read as it was, whatever ends the lines', () => {
    for (const body of [BODY, BODY.trimEnd(), BODY.replaceAll('\n', '\r\n'), '## A\n## B']) {
      for (const section of locateSections(body)) {
        expect(replaceSection(body, section.id, section.hash, section.text).body).toBe(body);
      }
    }
  });

  it('can be taken out, and can bring a new one with it', () => {
    expect(locateSections(write('refunds', '')).map((section) => section.id)).toEqual(['payments', 'limits-and-fees', 'refunds']);
    const added = write('limits-and-fees', '## Limits\n\nA.\n\n## Fees\n\nB.');
    expect(locateSections(added).map((section) => section.id)).toContain('fees');
  });

  it('is refused when the section changed, and not when another did', () => {
    const hash = findSection(BODY, 'refunds').hash;
    const elsewhere = BODY.replace('Limits.', 'Other limits.');
    expect(replaceSection(elsewhere, 'refunds', hash, '## Refunds').body).toContain('Other limits.');
    expect(() => replaceSection(BODY.replace('Old text.', 'x'), 'refunds', hash, '## Refunds')).toThrow('changed since');
  });

  it('refuses a text that would change what the rest of the page belongs to', () => {
    expect(() => write('refunds', 'No heading')).toThrow('starts with its heading');
    expect(() => write('refunds', '### Deeper')).toThrow('starts with its heading');
    expect(() => write('refunds', '## Refunds\n\n# Chapter')).toThrow('higher level');
    expect(() => write('refunds', '## Refunds\n\n```sh\nls')).toThrow('not closed');
    expect(() => write('refunds', `## Refunds\n\n${'x'.repeat(999_950)}`)).toThrow('longer than');
    expect(() => findSection(BODY, 'nothing')).toThrow('no such section');
  });

  it('says where the written section is when its new heading is taken', () => {
    const body = '## Setup\n\nPrecious.\n\n## Deploy\n\nOld.\n';
    const next = replaceSection(body, 'deploy', findSection(body, 'deploy').hash, '## Setup\n\nNew.');
    const at = locateSections(next.body).find((section) => section.from === next.from);
    expect(at).toMatchObject({ id: 'setup-2', text: '## Setup\n\nNew.' });
  });

  it('takes no code in a sentence for the start of a code block', () => {
    const body = '## One\n\n```npm test``` is the command\n\n## Two\n\nKept.\n';
    expect(locateSections(body).map((section) => section.id)).toEqual(['one', 'two']);
    expect(write('one', '## One\n\n```npm i``` installs', body)).toContain('## Two\n\nKept.');
  });

  it('names thousands of equal headings without slowing down', () => {
    const started = performance.now();
    const sections = locateSections('## a\n'.repeat(50_000) + '## a-3\n## b');
    expect(performance.now() - started).toBeLessThan(3_000);
    expect(new Set(sections.map((section) => section.id)).size).toBe(sections.length);
    expect(sections.at(-1)?.id).toBe('b');
    expect(locateSections('## a-2\n## a\n## a\n## a').map((section) => section.id)).toEqual(['a-2', 'a', 'a-3', 'a-4']);
  });
});
