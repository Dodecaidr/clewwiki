// @vitest-environment jsdom
import { Editor } from '@tiptap/core';
import type { JSONContent } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { afterEach, describe, expect, it } from 'vitest';

import {
  blockAt,
  copyBlock,
  currentKind,
  deleteBlock,
  moveBlock,
  moveHere,
  moveInTable,
  selectionProblem,
  startBlock,
  tablePlace,
  turnBlock,
  turnProblem,
  turnSelection,
} from '@/components/editor/commands';
import type { TurnTarget } from '@/components/editor/commands';
import { parseMarkdown, serializeDocument } from '@/components/editor/markdown-bridge';
import { createEditorExtensions } from '@/components/editor/schema';

// jsdom draws nothing, and the editor asks where the cursor is to scroll to it.
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

let editor: Editor;

const open = (markdown: string): void => {
  document.body.innerHTML = '';
  const element = document.createElement('div');
  document.body.append(element);
  editor = new Editor({ element, extensions: createEditorExtensions(), content: parseMarkdown(markdown).doc as JSONContent });
};
const markdown = (): string => serializeDocument(editor.getJSON(), parseMarkdown('')).trim();
/** Puts the caret right after the first place `text` is at. */
const caretAfter = (text: string): void => {
  let at = -1;
  editor.state.doc.descendants((node, pos) => {
    const found = node.isText ? node.text!.indexOf(text) : -1;
    if (at === -1 && found >= 0) at = pos + found + text.length;
  });
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at)));
};
const type = (text: string): void => {
  editor.view.dispatch(editor.state.tr.insertText(text));
};

afterEach(() => editor.destroy());

describe('turning a block into another', () => {
  const cases: Array<[from: string, TurnTarget, to: string]> = [
    ['Some **bold** text', 'h2', '## Some **bold** text'],
    ['## Title', 'paragraph', 'Title'],
    ['Text', 'bullet', '- Text'],
    ['Text', 'ordered', '1. Text'],
    ['Text', 'task', '- [ ] Text'],
    ['Text', 'quote', '> Text'],
    ['Text', 'warning', '> [!WARNING]\n> Text'],
    ['let a', 'code', '```\nlet a\n```'],
    ['- a\n- b', 'ordered', '1. a\n2. b'],
    ['- a\n  - deep\n- b', 'task', '- [ ] a\n  - deep\n- [ ] b'],
    ['1. a\n2. b', 'paragraph', 'a\n\nb'],
    ['- a\n- b', 'note', '> [!NOTE]\n> - a\n> - b'],
    ['- only', 'h3', '### only'],
    ['> a\n>\n> b', 'tip', '> [!TIP]\n> a\n>\n> b'],
    ['> [!NOTE]\n> a\n>\n> b', 'paragraph', 'a\n\nb'],
    ['```\none\ntwo\n```', 'paragraph', 'one\n\ntwo'],
  ];
  it.each(cases)('%j into %s', (from, target, to) => {
    open(from);
    expect(turnBlock(editor, 0, target)).toBe(true);
    expect(markdown()).toBe(to);
  });

  const refused: Array<[from: string, TurnTarget, ReturnType<typeof turnProblem>]> = [
    ['Some **bold** text', 'code', 'formatting'],
    ['- a\n- b', 'h2', 'items'],
    ['- [x] a', 'bullet', 'ticks'],
    ['> a', 'h2', 'inside'],
    ['```\na\n```', 'bullet', 'lines'],
    ['| a |\n| --- |\n| b |', 'paragraph', undefined],
  ];
  it.each(refused)('leaves %j alone when asked for %s', (from, target, problem) => {
    open(from);
    expect(turnProblem(editor.state.doc.child(0), target)).toBe(problem);
    expect(turnBlock(editor, 0, target)).toBe(false);
    expect(markdown()).toBe(from);
  });

  it('keeps the caret where it was in the words', () => {
    open('Hello world');
    for (const target of ['bullet', 'warning', 'paragraph', 'h2'] as const) {
      caretAfter('Hello');
      const box = blockAt(editor.state.doc, editor.state.selection.from)!;
      turnBlock(editor, box.pos, target);
      expect(editor.state.selection.$from.parent.textBetween(0, editor.state.selection.$from.parentOffset)).toMatch(/^Hello/);
      if (target !== 'h2') turnBlock(editor, 0, 'paragraph');
    }
  });

  it('is one step to undo', () => {
    open('- a\n- b');
    turnBlock(editor, 0, 'note');
    editor.commands.undo();
    expect(markdown()).toBe('- a\n- b');
  });

  it('works on what the caret is in inside a note, and on the note itself for another note', () => {
    open('> [!NOTE]\n> one\n>\n> two');
    caretAfter('two');
    expect(currentKind(editor.state)).toBe('paragraph');
    turnSelection(editor, 'bullet');
    expect(markdown()).toBe('> [!NOTE]\n> one\n>\n> - two');
    turnSelection(editor, 'warning');
    expect(markdown()).toBe('> [!WARNING]\n> one\n>\n> - two');
  });

  it('takes several blocks at once', () => {
    open('a\n\nb\n\nc');
    editor.commands.setTextSelection({ from: 1, to: 5 });
    expect(selectionProblem(editor.state, 'code')).toBe('items');
    turnSelection(editor, 'bullet');
    expect(markdown()).toBe('- a\n- b\n\nc');
  });
});

describe('starting a block', () => {
  it('uses the empty line, or makes one below', () => {
    open('Text');
    startBlock(editor, 'h2');
    type('Next');
    expect(markdown()).toBe('Text\n\n## Next');
  });

  it('leaves the list and stays in the note', () => {
    open('> [!NOTE]\n> - a\n> - b');
    caretAfter('b');
    startBlock(editor, 'h2', true);
    expect(markdown()).toBe('> [!NOTE]\n> - a\n>\n> ## b');
  });

  it('changes the list it is in', () => {
    open('- a\n- b');
    caretAfter('b');
    startBlock(editor, 'ordered', true);
    expect(markdown()).toBe('1. a\n2. b');
  });
});

describe('moving, copying, deleting', () => {
  it('swaps with the neighbour and keeps the caret', () => {
    open('one\n\n- a\n- b\n\nthree');
    const list = blockAt(editor.state.doc, 7)!;
    expect(list.node.type.name).toBe('bulletList');
    caretAfter('a');
    expect(moveBlock(editor, list.pos, -1)).toBe(true);
    type('!');
    expect(markdown()).toBe('- a!\n- b\n\none\n\nthree');
    expect(moveBlock(editor, 0, -1)).toBe(false);
  });

  it('moves an item first, and the list once there is nowhere left', () => {
    open('- a\n- b\n\nthree');
    caretAfter('a');
    moveHere(editor, 1);
    expect(markdown()).toBe('- b\n- a\n\nthree');
    moveHere(editor, 1);
    expect(markdown()).toBe('three\n\n- b\n- a');
  });

  it('copies below and writes in the copy', () => {
    open('one\n\ntwo');
    copyBlock(editor, 0);
    type('X');
    expect(markdown()).toBe('one\n\nXone\n\ntwo');
  });

  it('leaves a line when the last block goes', () => {
    open('one');
    deleteBlock(editor, 0);
    expect(editor.state.doc.childCount).toBe(1);
    type('new');
    expect(markdown()).toBe('new');
  });
});

describe('tables', () => {
  const table = '| a | b |\n| --- | --: |\n| 1 | 2 |\n| 3 | 4 |';

  it('says where the caret is', () => {
    open(table);
    caretAfter('4');
    expect(tablePlace(editor.state)).toEqual({ row: 2, column: 1, rows: 3, columns: 2, name: 'b', align: 'right' });
  });

  it('moves rows under the header and columns anywhere', () => {
    open(table);
    caretAfter('3');
    expect(moveInTable(editor, 'row', -1)).toBe(true);
    // The caret goes along: what is typed next is still in that cell.
    expect(editor.state.selection.$from.parent.textContent).toBe('3');
    expect(tablePlace(editor.state)).toMatchObject({ row: 1, column: 0 });
    expect(markdown()).toBe('| a | b |\n| --- | ---: |\n| 3 | 4 |\n| 1 | 2 |');
    caretAfter('3');
    expect(moveInTable(editor, 'row', -1)).toBe(false);
    expect(moveInTable(editor, 'column', 1)).toBe(true);
    expect(markdown()).toBe('| b | a |\n| ---: | --- |\n| 4 | 3 |\n| 2 | 1 |');
    caretAfter('a');
    expect(moveInTable(editor, 'row', 1)).toBe(false);
  });
});
