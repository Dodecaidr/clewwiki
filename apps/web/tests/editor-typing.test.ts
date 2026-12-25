// @vitest-environment jsdom
import { Editor } from '@tiptap/core';
import { afterEach, describe, expect, it } from 'vitest';

import { insertChart, insertMermaid, readLinkInput, setLink, toAddress } from '@/components/editor/commands';
import { delimiterCells, rowCells } from '@/components/editor/input-rules';
import { parseMarkdown, serializeDocument } from '@/components/editor/markdown-bridge';
import { createEditorExtensions } from '@/components/editor/schema';

// jsdom draws nothing, and the editor asks where the cursor is to scroll to it.
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

let editor: Editor;

afterEach(() => editor?.destroy());

function open(markdown = ''): Editor {
  editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: createEditorExtensions(),
    content: parseMarkdown(markdown).doc,
  });
  editor.commands.focus('end');
  return editor;
}

/** Types as a keyboard does: a letter at a time, `\n` being Enter. */
function type(text: string): void {
  for (const letter of text) {
    if (letter === '\n') {
      press('Enter');
      continue;
    }
    const { from, to } = editor.state.selection;
    const handled = editor.view.someProp('handleTextInput', (handle) => handle(editor.view, from, to, letter, () => editor.state.tr));
    if (!handled) editor.view.dispatch(editor.state.tr.insertText(letter, from, to));
  }
}

function press(key: string, modifiers: KeyboardEventInit = {}): boolean {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...modifiers });
  return editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, event)) === true;
}

const saved = (): string => serializeDocument(editor.getJSON(), parseMarkdown(''));

describe('typing', () => {
  it.each([
    ['price 2 * 3 * 4 = 24', 'price 2 * 3 * 4 = 24\n'],
    ['2 ** 3 ** 4', '2 ** 3 ** 4\n'],
    ['x _ y _ z', 'x _ y _ z\n'],
    ['a *word* b', 'a *word* b\n'],
    ['a **two words** b', 'a **two words** b\n'],
    ['a _word_ b', 'a *word* b\n'],
    ['a ~~word~~ b', 'a ~~word~~ b\n'],
  ])('keeps %s as Markdown reads it', (text, markdown) => {
    open();
    type(text);
    expect(saved()).toBe(markdown);
  });

  it('turns typed Markdown into what it means', () => {
    open();
    type('see [the docs](https://example.com/a) now');
    expect(saved()).toBe('see [the docs](https://example.com/a) now\n');
    editor.commands.clearContent();
    type('- [ ] milk\nbread');
    expect(saved()).toBe('- [ ] milk\n- [ ] bread\n');
    editor.commands.clearContent();
    type('- [x] done');
    expect(saved()).toBe('- [x] done\n');
    editor.commands.clearContent();
    type('- one\n[ ] two');
    expect(saved()).toBe('- one\n\n* [ ] two\n');
    editor.commands.clearContent();
    type('> [!WARNING]careful');
    expect(saved()).toBe('> [!WARNING]\n> careful\n');
    editor.commands.clearContent();
    type('| a | b |\n| --- | :-: |\none');
    expect(saved()).toBe('| a | b |\n| --- | :---: |\n| one | |\n');
  });

  it('leaves alone a link to a script and a list that is not one', () => {
    open();
    type('[x](javascript:alert(1))');
    expect(editor.getHTML()).not.toContain('<a');
    editor.commands.clearContent();
    type('[ ] ');
    expect(editor.isActive('taskItem')).toBe(true);
  });

  it('gives the characters back with one undo', () => {
    open();
    type('[docs](https://example.com)');
    expect(editor.getHTML()).toContain('<a');
    press('z', { ctrlKey: true });
    expect(editor.getText()).toBe('[docs](https://example.com)');
  });

  it('starts a line in a table cell with Enter, stored as <br>', () => {
    open('| a |\n| --- |\n| one |\n');
    editor.commands.setTextSelection(editor.state.doc.content.size - 4);
    type('\ntwo');
    expect(saved()).toBe('| a |\n| --- |\n| one<br>two |\n');
    expect(parseMarkdown(saved()).doc.content?.[0]?.content?.[1]?.content?.[0]?.content?.[0]?.content?.map((n) => n.type)).toEqual([
      'text',
      'hardBreak',
      'text',
    ]);
  });

  it('keeps Tab inside a list', () => {
    open('- one');
    expect(press('Tab')).toBe(true);
    open('one');
    expect(press('Tab')).toBe(false);
  });
});

describe('inserted blocks', () => {
  it.each([
    ['a drawing', () => insertMermaid(editor, 'graph TD; A-->B'), '```mermaid\ngraph TD; A-->B\n```'],
    ['a chart', () => insertChart(editor, '{}'), '```chart\n{}\n```'],
  ])('are not replaced by what is typed next: %s', (_name, insert, block) => {
    open('before');
    insert();
    type('after');
    expect(saved()).toBe(`before\n\n${block}\n\nafter\n`);
  });

  it('take the place of an empty line, and go under the table they were asked for in', () => {
    open();
    insertMermaid(editor, 'graph TD; A-->B');
    type('x');
    expect(saved()).toBe('```mermaid\ngraph TD; A-->B\n```\n\nx\n');
    open('| a |\n| --- |\n| b |');
    editor.commands.setTextSelection(4);
    insertMermaid(editor, 'graph TD; A-->B');
    expect(saved()).toBe('| a |\n| --- |\n| b |\n\n```mermaid\ngraph TD; A-->B\n```\n');
    open('- one\n- two');
    insertMermaid(editor, 'graph TD; A-->B');
    expect(saved()).toContain('- two\n  ```mermaid');
  });

  it('stay when they are selected and a letter is typed', () => {
    open('before\n\n```mermaid\ngraph TD; A-->B\n```');
    editor.commands.setNodeSelection(8);
    type('hi');
    expect(saved()).toBe('before\n\n```mermaid\ngraph TD; A-->B\n```\n\nhi\n');
  });
});

describe('links', () => {
  it('reads an address without its scheme as one', () => {
    expect(readLinkInput('github.com/deploy')).toBe('either');
    expect(toAddress('github.com/deploy')).toBe('https://github.com/deploy');
    expect(toAddress('ada@example.com')).toBe('mailto:ada@example.com');
    expect(toAddress('/spaces/A')).toBe('/spaces/A');
    expect(toAddress('http://localhost:3000/a')).toBe('http://localhost:3000/a');
  });

  it('does not take in what is typed after it', () => {
    open('word');
    editor.commands.selectAll();
    setLink(editor, 'https://example.com');
    type(' next');
    expect(saved()).toBe('[word](https://example.com) next\n');
  });
});

describe('rows of a typed table', () => {
  it('reads cells and alignments', () => {
    expect(rowCells('| a \\| b | c |')).toEqual(['a | b', 'c']);
    expect(rowCells('a | b')).toBeNull();
    expect(delimiterCells('| :-- | :-: | --: | - |')).toEqual(['left', 'center', 'right', null]);
    expect(delimiterCells('| a | - |')).toBeNull();
  });
});
