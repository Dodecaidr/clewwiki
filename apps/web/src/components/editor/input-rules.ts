import { Extension, InputRule, markInputRule, markPasteRule } from '@tiptap/core';
import type { AnyExtension, Editor } from '@tiptap/core';
import { CALLOUT_KINDS } from '@clewwiki/content/callouts';
import { Fragment } from '@tiptap/pm/model';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';

import { isAllowedLinkTarget } from './commands';

/**
 * Markdown typed by hand becomes what it means, and only what it means.
 *
 * What was typed is one Undo away: `Mod-z` straight after such a change gives
 * the characters back.
 */

/**
 * Emphasis whose markers touch the words. The editor's own rules also take
 * `2 * 3 * 4`, which in Markdown is a multiplication, and lose its stars.
 */
const touching = (mark: string): string => {
  const char = `\\${mark[0]}`;
  const marker = char.repeat(mark.length);
  return `(${marker}([^\\s${char}](?:[^${char}]*[^\\s${char}])?)${marker})`;
};
const typed = (mark: string) => new RegExp(`(?:^|\\s)${touching(mark)}$`);
const pasted = (mark: string) => new RegExp(`(?:^|\\s)${touching(mark)}(?![^\\s.,:;!?)])`, 'g');

const MARKERS: Record<string, string[]> = { bold: ['**', '__'], italic: ['*', '_'], strike: ['~~'] };

/** The emphasis extensions with rules that agree with Markdown. */
export function withStrictEmphasis(extensions: AnyExtension[]): AnyExtension[] {
  return extensions.map((extension) => {
    const markers = MARKERS[extension.name];
    if (!markers) return extension;
    return (extension as unknown as { extend: (config: object) => AnyExtension }).extend({
      addInputRules(this: { type: Parameters<typeof markInputRule>[0]['type'] }) {
        return markers.map((marker) => markInputRule({ find: typed(marker), type: this.type }));
      },
      addPasteRules(this: { type: Parameters<typeof markPasteRule>[0]['type'] }) {
        return markers.map((marker) => markPasteRule({ find: pasted(marker), type: this.type }));
      },
    });
  });
}

/** `| a | b |` as its cells, or null when a line is not a row of a table. */
export function rowCells(line: string): string[] | null {
  const text = line.trim();
  if (!/^\|.*\|$/.test(text) || text.length < 3) return null;
  return text
    .slice(1, -1)
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, '|'));
}

/** The alignments a `| --- | :-: |` line asks for, or null when it is not one. */
export function delimiterCells(line: string): Array<'left' | 'center' | 'right' | null> | null {
  const cells = rowCells(line);
  if (!cells || !cells.every((cell) => /^:?-+:?$/.test(cell))) return null;
  return cells.map((cell) =>
    cell.startsWith(':') ? (cell.endsWith(':') && cell.length > 1 ? 'center' : 'left') : cell.endsWith(':') ? 'right' : null,
  );
}

/** Enter after a header row and a `| --- |` line under it: the two become a table. */
function tableFromLines(editor: Editor): boolean {
  const { $from, empty } = editor.state.selection;
  if (!empty || $from.parent.type.name !== 'paragraph' || $from.parentOffset !== $from.parent.content.size) return false;
  const align = delimiterCells($from.parent.textContent);
  const container = $from.node($from.depth - 1);
  const index = $from.index($from.depth - 1);
  const above = index > 0 ? container.child(index - 1) : null;
  if (!align || above?.type.name !== 'paragraph') return false;
  const head = rowCells(above.textContent);
  if (!head || head.length !== align.length) return false;
  const { nodes, text } = editor.schema;
  const { table, tableRow, tableHeader, tableCell, paragraph } = nodes;
  if (!table || !tableRow || !tableHeader || !tableCell || !paragraph) return false;
  const from = $from.before() - above.nodeSize;
  if (!container.canReplaceWith(index - 1, index + 1, table)) return false;
  return editor.commands.command(({ tr, dispatch }) => {
    if (!dispatch) return true;
    const node: ProseMirrorNode = table.create(null, [
      tableRow.create(
        null,
        head.map((cell, column) =>
          tableHeader.create({ align: align[column] }, paragraph.create(null, cell === '' ? null : text.call(editor.schema, cell))),
        ),
      ),
      tableRow.create(null, align.map((value) => tableCell.create({ align: value }, paragraph.create()))),
    ]);
    tr.replaceWith(from, $from.after(), node);
    // Into the first cell of the empty row.
    tr.setSelection(TextSelection.near(tr.doc.resolve(from + 1 + node.child(0).nodeSize + 1)));
    return true;
  });
}

export const MarkdownTyping = Extension.create({
  name: 'markdownTyping',
  // Ahead of the list and paragraph keys, which would take Enter first.
  priority: 1000,

  addInputRules() {
    return [
      // [text](address)
      new InputRule({
        find: /(?<!!)\[([^[\]\n]+)\]\(([^()\s]+)\)$/,
        handler: ({ state, range, match }) => {
          const [, words = '', href = ''] = match;
          const link = state.schema.marks.link;
          if (!link || !isAllowedLinkTarget(href)) return null;
          state.tr
            .replaceWith(range.from, range.to, state.schema.text(words, [link.create({ href })]))
            .removeStoredMark(link);
          return undefined;
        },
      }),
      // "- [ ] " and "- [x] ": the dash has already made a list by now.
      new InputRule({
        find: /^\[([ xX]?)\]\s$/,
        handler: ({ state, range, match }) => {
          const $from = state.doc.resolve(range.from);
          const { taskList, taskItem } = state.schema.nodes;
          const item = $from.node(-1);
          if (!taskList || !taskItem || item?.type.name !== 'listItem' || $from.index(-1) !== 0) return null;
          // The item leaves its list for one of tasks; what was above and below it stays as it was.
          const list = $from.node(-2);
          const index = $from.index(-2);
          const above: ProseMirrorNode[] = [];
          const below: ProseMirrorNode[] = [];
          list.forEach((child, _offset, at) => {
            if (at !== index) (at < index ? above : below).push(child);
          });
          const line = $from.parent.cut(range.to - $from.start());
          const task = taskList.create(null, taskItem.create({ checked: /x/i.test(match[1] ?? '') }, item.content.replaceChild(0, line)));
          const before = above.length > 0 ? list.copy(Fragment.from(above)) : null;
          const at = $from.before(-2);
          state.tr.replaceWith(at, $from.after(-2), [
            ...(before ? [before] : []),
            task,
            ...(below.length > 0 ? [list.copy(Fragment.from(below))] : []),
          ]);
          state.tr.setSelection(TextSelection.create(state.tr.doc, at + (before?.nodeSize ?? 0) + 3));
          return undefined;
        },
      }),
      // "> [!NOTE]": the angle bracket has already made a quote.
      new InputRule({
        find: new RegExp(`^\\[!(${CALLOUT_KINDS.join('|')})\\]$`, 'i'),
        handler: ({ state, range, match }) => {
          const $from = state.doc.resolve(range.from);
          const callout = state.schema.nodes.callout;
          if (!callout || $from.node(-1)?.type.name !== 'blockquote' || $from.index(-1) !== 0) return null;
          state.tr
            .delete(range.from, range.to)
            .setNodeMarkup($from.before(-1), callout, { kind: String(match[1]).toUpperCase() });
          return undefined;
        },
      }),
    ];
  },

  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        // A cell has one paragraph, so Enter in it starts a line and not a new block.
        if (editor.isActive('table') && editor.state.selection.$from.parent.type.name === 'paragraph') {
          return editor.isActive('tableCell') || editor.isActive('tableHeader') ? editor.commands.setHardBreak() : false;
        }
        return tableFromLines(editor);
      },
      // What was typed comes back first; the next one is an ordinary undo.
      'Mod-z': ({ editor }) => editor.commands.undoInputRule(),
    };
  },
});
