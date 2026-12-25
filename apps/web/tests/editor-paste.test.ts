// @vitest-environment jsdom
import { Editor } from '@tiptap/core';
import { afterEach, describe, expect, it } from 'vitest';

import { parseMarkdown, serializeDocument } from '@/components/editor/markdown-bridge';
import { cleanPastedHtml, htmlForCell, looksLikeMarkdown, tableFromTabs } from '@/components/editor/paste';
import { createEditorExtensions } from '@/components/editor/schema';

let editor: Editor | null = null;
const losses = new Set<string>();

// jsdom has no ClipboardEvent; ProseMirror only needs one to carry the paste.
if (typeof globalThis.ClipboardEvent === 'undefined') {
  class ClipboardEventShim extends Event {
    readonly clipboardData: DataTransfer | null = null;
  }
  (globalThis as unknown as { ClipboardEvent: typeof Event }).ClipboardEvent = ClipboardEventShim;
}

afterEach(() => {
  editor?.destroy();
  editor = null;
  losses.clear();
});

/** Pastes HTML into an empty editor the way the browser would, and saves. */
function pasteAsMarkdown(html: string): string {
  editor = new Editor({
    element: document.createElement('div'),
    extensions: createEditorExtensions(),
    editorProps: { transformPastedHTML: (source) => cleanPastedHtml(source, (loss) => losses.add(loss)) },
  });
  editor.view.pasteHTML(html);
  return serializeDocument(editor.getJSON(), parseMarkdown(''));
}

describe('pasting what Markdown has another shape for', () => {
  it('keeps paragraphs and lists of a cell in their cell', () => {
    const markdown = pasteAsMarkdown(
      '<table><tr><th>K</th><th>V</th></tr><tr><td>x</td><td><p>line1</p><p>line2</p><ul><li>a</li><li><b>b</b></li></ul></td></tr></table>',
    );
    expect(markdown).toBe('| K | V |\n| --- | --- |\n| x | line1<br>line2<br>• a<br>• **b** |\n');
    expect([...losses]).toEqual(['cellLists']);
  });

  it('keeps every value in its own column when cells are merged', () => {
    const markdown = pasteAsMarkdown(
      '<table><tr><td>Team</td><td>Name</td><td>Role</td></tr><tr><td rowspan="2">Ops</td><td>Ann</td><td>SRE</td></tr>' +
        '<tr><td>Bob</td><td>SRE</td></tr><tr><td colspan="2">Total</td><td>2</td></tr></table>',
    );
    expect(markdown).toBe(
      '| Team | Name | Role |\n| --- | --- | --- |\n| Ops | Ann | SRE |\n| | Bob | SRE |\n| Total | | 2 |\n',
    );
    expect([...losses]).toEqual(['mergedCells']);
  });

  it('writes a table inside a cell as lines', () => {
    expect(pasteAsMarkdown('<table><tr><td>a</td></tr><tr><td>b<table><tr><td>1</td><td>2</td></tr></table></td></tr></table>')).toBe(
      '| a |\n| --- |\n| b<br>1, 2 |\n',
    );
    expect([...losses]).toEqual(['nestedTables']);
  });

  it('reads lists written by Word', () => {
    const item = (level: number, marker: string, text: string) =>
      `<p class=MsoListParagraph style='margin-left:36pt;mso-list:l0 level${level} lfo1'><!--[if !supportLists]--><span style='mso-list:Ignore'>${marker}<span>&nbsp;&nbsp;</span></span><!--[endif]-->${text}</p>`;
    expect(pasteAsMarkdown(`<p>Before</p>${item(1, '·', 'First')}${item(2, 'o', 'Inner')}${item(1, '·', 'Second')}<p>After</p>${item(1, '1.', 'One')}`)).toBe(
      'Before\n\n- First\n  - Inner\n- Second\n\nAfter\n\n1. One\n',
    );
  });

  it('keeps the ticks of a checklist', () => {
    expect(
      pasteAsMarkdown(
        '<ul class="contains-task-list"><li class="task-list-item"><input type="checkbox" checked=""> done</li><li class="task-list-item"><input type="checkbox"> not yet</li></ul>',
      ),
    ).toBe('- [x] done\n- [ ] not yet\n');
  });

  it('says when a picture could not come along', () => {
    expect(pasteAsMarkdown('<p>See <img src="file:///C:/a.png"> here</p>')).toBe('See here\n');
    expect([...losses]).toEqual(['images']);
  });

  it('makes a table of lines divided by tabs', () => {
    expect(pasteAsMarkdown(tableFromTabs('a\tb\r\n1\t<2\n')!)).toBe('| a | b |\n| --- | --- |\n| 1 | <2 |\n');
    expect(tableFromTabs('a\tb\nc')).toBeNull();
    expect(tableFromTabs('one line')).toBeNull();
  });
});

describe('pasting HTML from other applications', () => {
  it('keeps headings, emphasis, links and lists, and drops fonts and colours', () => {
    const markdown = pasteAsMarkdown(
      '<meta charset="utf-8"><h2 style="font-family: Georgia">Release notes</h2>' +
        '<p><span style="font-family: Comic Sans MS; font-size: 18pt; color: #ff0000">Read the ' +
        '<b>migration</b> <i>guide</i> at <a href="https://example.com/guide">the wiki</a>.</span></p>' +
        '<ul><li>First</li><li>Second<ol><li>nested</li></ol></li></ul>',
    );
    expect(markdown).toBe(
      '## Release notes\n\nRead the **migration** *guide* at [the wiki](https://example.com/guide).\n\n- First\n- Second\n  1. nested\n',
    );
    expect(markdown).not.toMatch(/Comic|Georgia|ff0000|font|color|style/i);
  });

  it('turns a pasted table into a GFM table with a header row', () => {
    const markdown = pasteAsMarkdown(
      '<table><tbody><tr><th>Service</th><th style="text-align: right">p95</th></tr>' +
        '<tr><td><span style="color: blue">API</span></td><td style="text-align: right">120 ms</td></tr></tbody></table>',
    );
    expect(markdown).toBe('| Service | p95 |\n| --- | ---: |\n| API | 120 ms |\n');
  });

  it('does not make a Google Docs selection bold because of its wrapper', () => {
    const markdown = pasteAsMarkdown(
      '<b style="font-weight:normal;" id="docs-internal-guid-1234"><p dir="ltr"><span style="font-weight:700">Bold</span>' +
        '<span style="font-weight:400"> and plain</span></p></b>',
    );
    expect(markdown).toBe('**Bold** and plain\n');
  });

  it('ignores Word style sheets, conditional comments and Office tags', () => {
    const markdown = pasteAsMarkdown(
      '<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><style>p.MsoNormal { font-family: Calibri }</style></head>' +
        '<body><!--[if gte mso 9]><xml><o:OfficeDocumentSettings/></xml><![endif]-->' +
        '<p class="MsoNormal">Hello<o:p></o:p></p></body></html>',
    );
    expect(markdown).toBe('Hello\n');
  });

  it('does not turn embedded or script image sources into images', () => {
    const markdown = pasteAsMarkdown(
      '<p>a<img src="data:image/png;base64,AAAA">b<img src="javascript:alert(1)">c<img src="https://example.com/x.png" alt="x"></p>',
    );
    expect(markdown).toBe('abc![x](https://example.com/x.png)\n');
  });

  it('keeps pasted markup-like text as text', () => {
    const markdown = pasteAsMarkdown('<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>');
    expect(markdown).toBe('\\<script>alert(1)\\</script>\n');
  });
});

describe('recognising pasted Markdown', () => {
  it('treats structured plain text as Markdown', () => {
    expect(looksLikeMarkdown('## Plan\n\n- one\n- two')).toBe(true);
    expect(looksLikeMarkdown('| a | b |\n|---|---|')).toBe(true);
    expect(looksLikeMarkdown('```ts\ncode\n```')).toBe(true);
  });

  it('leaves ordinary prose alone', () => {
    expect(looksLikeMarkdown('Just a sentence.')).toBe(false);
    expect(looksLikeMarkdown('2 * 3 = 6')).toBe(false);
  });
});

describe('pasting into a cell', () => {
  it('makes lines of one cell out of paragraphs and lists', () => {
    expect(htmlForCell('<p>one</p><p>two <b>bold</b></p>')).toBe('<p>one<br>two <b>bold</b></p>');
    expect(htmlForCell('<ul><li>a</li><li>b</li></ul>', (loss) => losses.add(loss))).toBe('<p>• a<br>• b</p>');
    expect([...losses]).toEqual(['cellLists']);
  });

  it('leaves a table and a single line to the usual way', () => {
    expect(htmlForCell('<table><tr><td>a</td></tr></table>')).toBeNull();
    expect(htmlForCell('<p>just words</p>')).toBeNull();
  });
});

describe('powers and indexes', () => {
  it.each([
    ['<p>10<sup>6</sup></p>', '10⁶\n'],
    ['<p>H<sub>2</sub>O, 10<sup>−3</sup></p>', 'H₂O, 10⁻³\n'],
    ['<p>x<sup>ab</sup></p>', 'x^ab\n'],
    ['<p>words<sup>[1]</sup></p>', 'words\\[1]\n'],
  ])('keeps %s apart from the number', (html, markdown) => {
    expect(pasteAsMarkdown(html)).toBe(markdown);
  });
});
