import { describe, expect, it } from 'vitest';

import { fieldErrors } from '@/components/ui/field-errors';
import { lowerHeadings, renderMarkdown } from '@/lib/pages/markdown';

describe('what went wrong with a form', () => {
  const read = (code: 'name' | 'taken' | 'closed' | undefined) =>
    fieldErrors(code, { name: 'name', taken: 'email' }, (error) => `say ${error}`);

  it('stands under the field it is about, and only there', () => {
    expect([read('taken').form, read('taken').at('email'), read('taken').at('name')]).toEqual([null, 'say taken', undefined]);
  });

  it('stands above the form when it is about none of them', () => {
    expect([read('closed').form, read('closed').at('email')]).toEqual(['say closed', undefined]);
    expect([read(undefined).form, read(undefined).at('email')]).toEqual([null, undefined]);
  });
});

it('lowers the headings of a text shown under a title, and nothing else', async () => {
  const html = lowerHeadings(await renderMarkdown('# One\n\n## Two\n\n###### Six\n\n`<h1>`\n\n---'));
  expect([...html.matchAll(/<(h\d)/g)].map((match) => match[1])).toEqual(['h2', 'h3', 'h6']);
  expect(html).toContain('</h2>');
  expect(html).toContain('<hr');
  expect(html).toContain('<code>&#x3C;h1>');
});
