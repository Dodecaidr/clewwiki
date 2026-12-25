import { NodeSelection, Selection, TextSelection } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { Fragment } from '@tiptap/pm/model';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { CalloutKind } from '@clewwiki/content/callouts';
import type { Editor, JSONContent } from '@tiptap/core';
import { moveTableColumn, moveTableRow, selectedRect, TableMap } from '@tiptap/pm/tables';

/**
 * Editor commands the toolbar, the slash menu and the keyboard share, so a
 * block inserted from any of them is the same block.
 */

export type ColumnAlign = 'left' | 'center' | 'right' | null;

/**
 * Sets the alignment of every column the selection touches. Markdown aligns
 * whole columns — the delimiter row has one entry per column — so a single
 * cell cannot be aligned on its own.
 */
export function setColumnAlign(editor: Editor, align: ColumnAlign): boolean {
  const { state, view } = editor;
  let rect;
  try {
    rect = selectedRect(state);
  } catch {
    return false;
  }
  const { map, tableStart, left, right } = rect;
  const tr = state.tr;
  for (let column = left; column < right; column += 1) {
    for (let row = 0; row < map.height; row += 1) {
      const offset = map.map[row * map.width + column];
      if (offset === undefined) continue;
      const position = tableStart + offset;
      const cell = tr.doc.nodeAt(position);
      if (!cell) continue;
      tr.setNodeMarkup(position, undefined, { ...cell.attrs, align });
    }
  }
  view.dispatch(tr);
  view.focus();
  return true;
}

/* ------------------------------------------------------------------ */
/* Blocks                                                              */
/* ------------------------------------------------------------------ */

export interface BlockAt {
  node: ProseMirrorNode;
  pos: number;
  /** What the block stands in, and which child of it the block is. */
  parent: ProseMirrorNode;
  index: number;
}

const isBox = (node: ProseMirrorNode): boolean => node.type.name === 'callout' || node.type.name === 'blockquote';

/** The block of the page a position is in. `inner` looks inside quotes and notes as well. */
export function blockAt(doc: ProseMirrorNode, at: number, inner = false): BlockAt | null {
  const $at = doc.resolve(Math.min(Math.max(at, 0), doc.content.size));
  let depth = 0;
  while (inner && depth < $at.depth && isBox($at.node(depth + 1))) depth += 1;
  if (depth === $at.depth && depth > 0 && !$at.nodeAfter) depth -= 1;
  const parent = $at.node(depth);
  const index = Math.min($at.index(depth), parent.childCount - 1);
  const node = index < 0 ? null : parent.child(index);
  return node ? { node, pos: $at.posAtIndex(index, depth), parent, index } : null;
}

export type TurnTarget =
  | 'paragraph'
  | 'h2'
  | 'h3'
  | 'bullet'
  | 'ordered'
  | 'task'
  | 'quote'
  | 'code'
  | 'note'
  | 'tip'
  | 'warning'
  | 'caution';

const LIST_OF: Partial<Record<TurnTarget, [list: string, item: string]>> = {
  bullet: ['bulletList', 'listItem'],
  ordered: ['orderedList', 'listItem'],
  task: ['taskList', 'taskItem'],
};
const CALLOUT_OF: Partial<Record<TurnTarget, CalloutKind>> = {
  note: 'NOTE',
  tip: 'TIP',
  warning: 'WARNING',
  caution: 'CAUTION',
};

/** What a block is now, by the name it is turned into it with; null for the ones that turn into nothing. */
export function kindOfBlock(node: ProseMirrorNode): TurnTarget | 'h1' | 'other' {
  switch (node.type.name) {
    case 'paragraph':
      return 'paragraph';
    case 'heading':
      return node.attrs.level === 1 ? 'h1' : node.attrs.level === 2 ? 'h2' : 'h3';
    case 'bulletList':
      return 'bullet';
    case 'orderedList':
      return 'ordered';
    case 'taskList':
      return 'task';
    case 'blockquote':
      return 'quote';
    case 'codeBlock':
      return 'code';
    case 'callout':
      return ({ NOTE: 'note', TIP: 'tip', WARNING: 'warning', CAUTION: 'caution' } as const)[
        String(node.attrs.kind) as 'NOTE'
      ] ?? 'other';
    default:
      return 'other';
  }
}

/** Why a block cannot become another: what would be lost on the way. */
export type TurnProblem = 'busy' | 'formatting' | 'items' | 'ticks' | 'lines' | 'inside';

const isTicked = (node: ProseMirrorNode): boolean => {
  let ticked = false;
  node.descendants((child) => {
    if (child.type.name === 'taskItem' && child.attrs.checked) ticked = true;
    return !ticked;
  });
  return ticked;
};

const isPlain = (node: ProseMirrorNode): boolean => {
  let plain = true;
  node.forEach((child) => {
    if (child.type.name !== 'hardBreak' && (!child.isText || child.marks.length > 0)) plain = false;
  });
  return plain;
};

/** Null when `node` can become `target` with nothing lost, `undefined` when it never can. */
export function turnProblem(node: ProseMirrorNode, target: TurnTarget): TurnProblem | null | undefined {
  const kind = kindOfBlock(node);
  if (node.isTextblock && !node.type.spec.code) {
    return target === 'code' && !isPlain(node) ? 'formatting' : null;
  }
  if (kind === 'code') return target === 'paragraph' || target === 'code' ? null : 'lines';
  if (LIST_OF[kind as TurnTarget]) {
    if (target === 'code') return 'items';
    if (target === 'h2' || target === 'h3') {
      if (node.childCount > 1 || node.firstChild!.childCount > 1) return 'items';
      return isTicked(node) ? 'ticks' : null;
    }
    return kind === 'task' && (target === 'bullet' || target === 'ordered' || target === 'paragraph') && isTicked(node)
      ? 'ticks'
      : null;
  }
  if (isBox(node)) return target === 'paragraph' || target === 'quote' || CALLOUT_OF[target] ? null : 'inside';
  return undefined;
}

/** A list as another kind of list, with the lists inside it. */
function relist(node: ProseMirrorNode, list: string, item: string): ProseMirrorNode {
  const { nodes } = node.type.schema;
  const items: ProseMirrorNode[] = [];
  node.forEach((child) => {
    const parts: ProseMirrorNode[] = [];
    child.forEach((part) => parts.push(part));
    items.push(nodes[item]!.create(null, parts));
  });
  return nodes[list]!.create({ spread: node.attrs.spread ?? false }, items);
}

/** What `node` becomes; call only when `turnProblem` has nothing against it. */
function turned(node: ProseMirrorNode, target: TurnTarget): ProseMirrorNode[] {
  const { nodes } = node.type.schema;
  const kind = kindOfBlock(node);
  const children: ProseMirrorNode[] = [];
  node.forEach((child) => children.push(child));
  const list = LIST_OF[target];
  const callout = CALLOUT_OF[target];

  if (LIST_OF[kind as TurnTarget]) {
    if (list) return [relist(node, ...list)];
    if (target === 'quote') return [nodes.blockquote!.create(null, node)];
    if (callout) return [nodes.callout!.create({ kind: callout }, node)];
    const parts = children.flatMap((item) => {
      const inside: ProseMirrorNode[] = [];
      item.forEach((part) => inside.push(part));
      return inside;
    });
    return target === 'paragraph' ? parts : [nodes.heading!.create({ level: target === 'h2' ? 2 : 3 }, parts[0]!.content)];
  }
  if (isBox(node)) {
    if (target === 'quote') return [nodes.blockquote!.create(null, node.content)];
    if (callout) return [nodes.callout!.create({ kind: callout }, node.content)];
    return children;
  }
  const { schema } = node.type;
  if (kind === 'code') {
    if (target === 'code') return [node];
    return node.textContent
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => nodes.paragraph!.create(null, schema.text(line)))
      .concat(node.textContent.trim() === '' ? [nodes.paragraph!.create()] : []);
  }
  const paragraph = nodes.paragraph!.create(null, node.content);
  if (list) return [nodes[list[0]]!.create(null, nodes[list[1]]!.create(null, paragraph))];
  if (callout) return [nodes.callout!.create({ kind: callout }, paragraph)];
  switch (target) {
    case 'h2':
    case 'h3':
      return [nodes.heading!.create({ level: target === 'h2' ? 2 : 3 }, node.content)];
    case 'quote':
      return [nodes.blockquote!.create(null, paragraph)];
    case 'code': {
      const text = children.map((child) => (child.isText ? child.text! : '\n')).join('');
      return [nodes.codeBlock!.create(null, text === '' ? undefined : schema.text(text))];
    }
    default:
      return [paragraph];
  }
}

/** The caret at the same distance from the end of what a block became. */
function restoreCaret(tr: Transaction, end: number, fromEnd: number, start: number): void {
  tr.setSelection(Selection.near(tr.doc.resolve(Math.max(start, end - fromEnd)), -1));
}

/**
 * Whether somebody else is writing in the block at `pos`. A block that changes
 * its kind is a new one in the shared document: what they type in the old one
 * at that moment would be lost with it.
 */
export function isWrittenByOthers(editor: Editor, pos: number): boolean {
  const dom = editor.view.nodeDOM(pos);
  return dom instanceof Element && dom.querySelector('.collab-caret') !== null;
}

/** Turns the block at `pos` into another kind. False when something in it would be lost. */
export function turnBlock(editor: Editor, pos: number, target: TurnTarget): boolean {
  const { state, view } = editor;
  const node = state.doc.nodeAt(pos);
  if (!node || turnProblem(node, target) !== null) return false;
  if (kindOfBlock(node) === target) return true;
  const next = Fragment.from(turned(node, target));
  const { tr } = state;
  const $pos = state.doc.resolve(pos);
  if (!$pos.parent.canReplace($pos.index(), $pos.index() + 1, next)) return false;
  // Where the text ends and the caret is, counted without the wrappers around it.
  const caret = state.selection.from;
  const inside = caret > pos && caret < pos + node.nodeSize;
  const fromEnd = inside ? state.doc.textBetween(caret, pos + node.nodeSize, '\n', '\ufffc').length : 0;
  tr.replaceWith(pos, pos + node.nodeSize, next);
  let at = pos + next.size;
  for (let left = fromEnd; at > pos; at -= 1) {
    if (tr.doc.resolve(at).parent.isTextblock && tr.doc.textBetween(at, pos + next.size, '\n', '\ufffc').length >= left) break;
  }
  restoreCaret(tr, at, 0, pos + 1);
  view.dispatch(tr.scrollIntoView());
  view.focus();
  return true;
}

/** The kind of what is being written now, for the toolbar. */
export function currentKind(state: EditorState): ReturnType<typeof kindOfBlock> {
  const block = blockAt(state.doc, state.selection.from, true);
  return block ? kindOfBlock(block.node) : 'other';
}

/** Whether what is selected can be turned into `target`, as `turnProblem` says it. */
export function selectionProblem(state: EditorState, target: TurnTarget): TurnProblem | null | undefined {
  const first = blockAt(state.doc, state.selection.from, true);
  const last = blockAt(state.doc, state.selection.to, true);
  if (!first || !last) return undefined;
  if (first.pos === last.pos) return turnProblem(first.node, target);
  return target === 'code' ? 'items' : null;
}

/** The same, and whether somebody else is writing there. */
export function selectionProblemNow(editor: Editor, target: TurnTarget): TurnProblem | null | undefined {
  const { state } = editor;
  const problem = selectionProblem(state, target);
  const { from, to } = state.selection;
  let busy = false;
  state.doc.nodesBetween(from, to, (_node, pos, parent) => {
    if (parent === state.doc) busy ||= isWrittenByOthers(editor, pos);
    return false;
  });
  return problem === null && busy ? 'busy' : problem;
}

/** Turns what the caret is in, or every block the selection touches. */
export function turnSelection(editor: Editor, target: TurnTarget): boolean {
  const { state } = editor;
  const first = blockAt(state.doc, state.selection.from, true);
  const last = blockAt(state.doc, state.selection.to, true);
  if (!first || !last) return false;
  const box = blockAt(state.doc, state.selection.from);
  if (first.pos === last.pos) {
    // Inside a note the note itself changes kind, or goes.
    if (box && box.pos !== first.pos && (CALLOUT_OF[target] || target === 'quote' || kindOfBlock(first.node) === target)) {
      return turnBlock(editor, box.pos, target);
    }
    return turnBlock(editor, first.pos, target);
  }
  const chain = editor.chain().focus();
  switch (target) {
    case 'bullet':
      return chain.toggleBulletList().run();
    case 'ordered':
      return chain.toggleOrderedList().run();
    case 'task':
      return chain.toggleTaskList().run();
    case 'paragraph':
      return chain.setParagraph().run();
    case 'h2':
    case 'h3':
      return chain.setHeading({ level: target === 'h2' ? 2 : 3 }).run();
    case 'quote':
      return chain.wrapIn('blockquote').run();
    case 'code':
      return false;
    default:
      return chain.wrapIn('callout', { kind: CALLOUT_OF[target] }).run();
  }
}

/**
 * Starts a block of this kind at the caret: in the empty line there is, or in
 * a new one below. In a list the line leaves the list, and the list alone.
 */
export function startBlock(editor: Editor, target: TurnTarget, typedHere = false): boolean {
  if (!LIST_OF[target]) {
    for (let guard = 0; guard < 12; guard += 1) {
      const item = editor.isActive('taskItem') ? 'taskItem' : editor.isActive('listItem') ? 'listItem' : null;
      const { $from } = editor.state.selection;
      if (!item || (!typedHere && $from.parent.childCount > 0) || !editor.commands.liftListItem(item)) break;
    }
  } else if (typedHere && (editor.isActive('listItem') || editor.isActive('taskItem'))) {
    return turnSelection(editor, target);
  }
  const here = blockAt(editor.state.doc, editor.state.selection.from, true);
  if (!here) return false;
  if (typedHere || (here.node.type.name === 'paragraph' && here.node.childCount === 0)) return turnBlock(editor, here.pos, target);
  addLineBelow(editor, here.pos);
  const line = blockAt(editor.state.doc, editor.state.selection.from, true);
  return line ? turnBlock(editor, line.pos, target) : false;
}

/** An empty line under the block at `pos`, with the caret in it. */
export function addLineBelow(editor: Editor, pos: number): void {
  const { state, view } = editor;
  const node = state.doc.nodeAt(pos);
  if (!node) return;
  const at = pos + node.nodeSize;
  const { tr } = state;
  if (node.type.name === 'paragraph' && node.childCount === 0) tr.setSelection(TextSelection.create(tr.doc, pos + 1));
  else {
    tr.insert(at, state.schema.nodes.paragraph!.create());
    tr.setSelection(TextSelection.create(tr.doc, at + 1));
  }
  view.dispatch(tr.scrollIntoView());
  view.focus();
}

/** Swaps the block at `pos` with the one above or below. */
export function moveBlock(editor: Editor, pos: number, step: -1 | 1): boolean {
  const { state, view } = editor;
  const $pos = state.doc.resolve(pos);
  const index = $pos.index();
  const node = $pos.nodeAfter;
  const other = $pos.parent.maybeChild(index + step);
  if (!node || !other) return false;
  const from = step === -1 ? pos - other.nodeSize : pos;
  const to = from + node.nodeSize + other.nodeSize;
  const { tr, selection } = state;
  const caret = selection.from - pos;
  const inside = caret >= 0 && caret <= node.nodeSize;
  tr.replaceWith(from, to, step === -1 ? [node, other] : [other, node]);
  const start = step === -1 ? from : from + other.nodeSize;
  if (selection instanceof NodeSelection && selection.from === pos) tr.setSelection(NodeSelection.create(tr.doc, start));
  else if (inside) tr.setSelection(TextSelection.between(tr.doc.resolve(start + caret), tr.doc.resolve(start + Math.min(selection.to - pos, node.nodeSize))));
  view.dispatch(tr.scrollIntoView());
  view.focus();
  return true;
}

/** Where the keyboard moves things: the item of a list while there is room in the list, else the whole block. */
export function moveHere(editor: Editor, step: -1 | 1): boolean {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    if (!/^(listItem|taskItem)$/.test($from.node(depth).type.name)) continue;
    if ($from.node(depth - 1).maybeChild($from.index(depth - 1) + step)) return moveBlock(editor, $from.before(depth), step);
  }
  const block = blockAt(editor.state.doc, editor.state.selection.from);
  return block ? moveBlock(editor, block.pos, step) : false;
}

export function copyBlock(editor: Editor, pos: number): boolean {
  const { state, view } = editor;
  const node = state.doc.nodeAt(pos);
  if (!node) return false;
  const at = pos + node.nodeSize;
  const tr = state.tr.insert(at, node.type.create(node.attrs, node.content, node.marks));
  tr.setSelection(Selection.near(tr.doc.resolve(Math.min(at + 1, tr.doc.content.size))));
  view.dispatch(tr.scrollIntoView());
  view.focus();
  return true;
}

export function deleteBlock(editor: Editor, pos: number): boolean {
  const { state, view } = editor;
  const $pos = state.doc.resolve(pos);
  const node = $pos.nodeAfter;
  if (!node) return false;
  const { tr } = state;
  const end = pos + node.nodeSize;
  // The last one leaves a line to write in.
  if ($pos.parent.childCount === 1) tr.replaceWith(pos, end, state.schema.nodes.paragraph!.create());
  else tr.delete(pos, end);
  tr.setSelection(Selection.near(tr.doc.resolve(Math.min(pos, tr.doc.content.size)), 1));
  view.dispatch(tr.scrollIntoView());
  view.focus();
  return true;
}

/* ------------------------------------------------------------------ */
/* Tables                                                              */
/* ------------------------------------------------------------------ */

export interface TablePlace {
  row: number;
  column: number;
  rows: number;
  columns: number;
  /** The words at the top of the column. */
  name: string;
  align: ColumnAlign;
}

/** Which cell of a table the caret is in; null outside tables. */
export function tablePlace(state: EditorState): TablePlace | null {
  let rect;
  try {
    rect = selectedRect(state);
  } catch {
    return null;
  }
  const { map, table, top, left } = rect;
  const head = table.nodeAt(map.map[left]!);
  return { row: top, column: left, rows: map.height, columns: map.width, name: head?.textContent.trim() ?? '', align: (head?.attrs.align ?? null) as ColumnAlign };
}

/** Moves the row or the column the caret is in. The header row stays first: Markdown has no table without it. */
export function moveInTable(editor: Editor, what: 'row' | 'column', step: -1 | 1): boolean {
  const place = tablePlace(editor.state);
  if (!place) return false;
  const from = what === 'row' ? place.row : place.column;
  const to = from + step;
  if (to < (what === 'row' ? 1 : 0) || to >= (what === 'row' ? place.rows : place.columns) || (what === 'row' && from === 0)) return false;
  const move = what === 'row' ? moveTableRow : moveTableColumn;
  const { tableStart } = selectedRect(editor.state);
  const offset = editor.state.selection.$from.parentOffset;
  const done = move({ from, to, select: false })(editor.state, editor.view.dispatch);
  const table = editor.state.doc.nodeAt(tableStart - 1);
  if (done && table?.type.name === 'table') {
    // The caret goes with the cell; left where it was, it would stand under the table.
    const map = TableMap.get(table);
    const cell = tableStart + map.positionAt(what === 'row' ? to : place.row, what === 'row' ? place.column : to, table);
    const { tr } = editor.state;
    const length = tr.doc.nodeAt(cell)?.firstChild?.content.size ?? 0;
    editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, cell + 2 + Math.min(offset, length))));
  }
  editor.view.focus();
  return done;
}

/**
 * Puts a block at the cursor and the cursor under it, in a line of its own. The
 * block must not stay selected: the next letter typed would take its place.
 */
export function insertBlock(editor: Editor, block: JSONContent): boolean {
  return editor
    .chain()
    .focus()
    .command(({ tr, state, dispatch }) => {
      const node = state.schema.nodeFromJSON(block);
      const line = state.schema.nodes.paragraph!.create();
      const { selection } = tr;
      const { $to } = selection;
      let at = selection.to;
      let replace = 0;
      if (!(selection instanceof NodeSelection && selection.node.isBlock)) {
        // After the paragraph the cursor is in, or in place of it when it is empty.
        let depth = $to.depth;
        while (depth > 0) {
          const index = $to.index(depth - 1);
          if ($to.node(depth - 1).canReplaceWith(index + 1, index + 1, node.type)) break;
          depth -= 1;
        }
        if (depth === 0) return false;
        at = $to.after(depth);
        const index = $to.index(depth - 1);
        if ($to.node(depth).childCount === 0 && $to.node(depth - 1).canReplaceWith(index, index + 1, node.type)) {
          replace = $to.node(depth).nodeSize;
        }
      }
      if (!dispatch) return true;
      const next = tr.doc.resolve(at).nodeAfter;
      const hasLine = next?.type.name === 'paragraph' && next.childCount === 0;
      tr.replaceWith(at - replace, at, hasLine ? [node] : [node, line]);
      tr.setSelection(TextSelection.create(tr.doc, at - replace + node.nodeSize + 1)).scrollIntoView();
      return true;
    })
    .run();
}

export function insertMermaid(editor: Editor, source: string): boolean {
  return insertBlock(editor, { type: 'mermaidBlock', attrs: { source, meta: null } });
}

export function insertChart(editor: Editor, source: string): boolean {
  return insertBlock(editor, { type: 'chartBlock', attrs: { source, meta: null } });
}

export function insertTable(editor: Editor, rows: number, columns: number): boolean {
  // In a line of its own: a table put into words would cut them in two.
  startBlock(editor, 'paragraph');
  return editor.chain().focus().insertTable({ rows, cols: columns, withHeaderRow: true }).run();
}

/** Addresses a link may point at: the web, mail, and paths on this instance. */
export function isAllowedLinkTarget(href: string): boolean {
  const value = href.trim();
  if (value === '') return false;
  if (/^(https?:|mailto:)/i.test(value)) return true;
  if (value.startsWith('#') || (value.startsWith('/') && !value.startsWith('//'))) return true;
  return !/^[a-z][a-z0-9+.-]*:/i.test(value) && !value.startsWith('//');
}

/**
 * How to take what was typed into the link field: an address, words to look a
 * page up by, or `either`, such as `next.js` or `example.com/docs`.
 */
export function readLinkInput(value: string): 'address' | 'words' | 'either' {
  const text = value.trim();
  if (/^([a-z][a-z0-9+.-]*:\S|[/#])/i.test(text)) return 'address';
  return /^[^\s/]+\.[a-z]{2,}(\/\S*)?$/i.test(text) ? 'either' : 'words';
}

/** What was typed as an address, as one: `example.com/docs` is on the web, not a page beside this one. */
export function toAddress(value: string): string {
  const text = value.trim();
  if (readLinkInput(text) !== 'either') return text;
  return /^[^\s/@]+@[^\s/@]+$/.test(text) ? `mailto:${text}` : `https://${text}`;
}

/**
 * Links the selection. With nothing selected and no link under the cursor there
 * is nothing to link, so `title`, or the address itself, is written there.
 */
export function setLink(editor: Editor, href: string, title?: string): boolean {
  if (href.trim() === '') {
    return editor.chain().focus().extendMarkRange('link').unsetLink().run();
  }
  if (!isAllowedLinkTarget(href)) return false;
  const target = href.trim();
  if (editor.state.selection.empty && !editor.isActive('link')) {
    return editor
      .chain()
      .focus()
      .insertContent({ type: 'text', text: title?.trim() || target, marks: [{ type: 'link', attrs: { href: target } }] })
      // What is typed next is about the link, not in it.
      .unsetMark('link')
      .run();
  }
  return editor
    .chain()
    .focus()
    .extendMarkRange('link')
    .setLink({ href: target })
    .command(({ tr }) => {
      // From everything selected, the end is not inside a paragraph yet.
      tr.setSelection(Selection.near(tr.doc.resolve(tr.selection.to), -1));
      return true;
    })
    .unsetMark('link')
    .run();
}

/** Common languages for the code block picker; any other name can be typed. */
export const CODE_LANGUAGES = [
  'bash',
  'c',
  'cpp',
  'csharp',
  'css',
  'diff',
  'dockerfile',
  'go',
  'graphql',
  'html',
  'java',
  'javascript',
  'json',
  'kotlin',
  'markdown',
  'php',
  'python',
  'ruby',
  'rust',
  'sh',
  'sql',
  'swift',
  'toml',
  'ts',
  'tsx',
  'typescript',
  'xml',
  'yaml',
] as const;
