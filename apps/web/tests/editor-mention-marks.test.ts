import { getSchema } from '@tiptap/core';
import { describe, expect, it } from 'vitest';

import { bracketedMentions } from '@/components/editor/mention-marks';
import { createEditorExtensions } from '@/components/editor/schema';

const schema = getSchema(createEditorExtensions());
const page = (...content: object[]) => schema.nodeFromJSON({ type: 'doc', content });
const text = (value: string, marks?: object[]) => ({ type: 'text', text: value, ...(marks ? { marks } : {}) });
const names = (doc: ReturnType<typeof page>) => bracketedMentions(doc).map(({ from, to }) => doc.textBetween(from, to));

describe('mentions in the text view', () => {
  it('finds names in brackets, and leaves bare ones alone', () => {
    expect(names(page({ type: 'paragraph', content: [text('Ask @[Ada Lovelace] or @docs-bot, then @[Max Stone].')] }))).toEqual([
      '@[Ada Lovelace]',
      '@[Max Stone]',
    ]);
  });

  it('does not touch code', () => {
    expect(names(page({ type: 'codeBlock', content: [text('@[Ada Lovelace]')] }))).toEqual([]);
    expect(names(page({ type: 'paragraph', content: [text('@[Ada Lovelace]', [{ type: 'code' }])] }))).toEqual([]);
  });
});
