import type { Editor } from '@tiptap/core';

import { insertBlock, insertTable, startBlock } from './commands';
import type { TurnTarget } from './commands';
import type { EditorIconName } from './editor-icons';

/**
 * What a writer can put into a page: one list for the button on the bar, the
 * `+` beside a block and the `/` in the text.
 */

export interface BlockItemActions {
  openImage: () => void;
  openFile: () => void;
  openPageLink: () => void;
  openMermaid: () => void;
  openChart: () => void;
}

export const BLOCK_GROUPS = ['data', 'text', 'notes', 'drawings'] as const;
export type BlockGroup = (typeof BLOCK_GROUPS)[number];

export interface BlockItem {
  /** Named by `insert_<id>` and explained by `insertAbout_<id>`, where `about` is set. */
  id: EditorIconName;
  group: BlockGroup;
  about?: true;
  /** What to type for the same. */
  typed?: string;
  /** Extra words the `/` menu matches on, in English and Russian. */
  words: string;
  /** `typedHere` when the line it was asked for in is the one to change. */
  run: (editor: Editor, actions: BlockItemActions, typedHere: boolean) => void;
}

const start =
  (target: TurnTarget) =>
  (editor: Editor, _actions: BlockItemActions, typedHere: boolean): void => {
    startBlock(editor, target, typedHere);
  };

export const BLOCK_ITEMS: readonly BlockItem[] = [
  { id: 'table', group: 'data', about: true, words: 'table grid excel sheets таблица эксель', run: (editor) => void insertTable(editor, 3, 3) },
  { id: 'image', group: 'data', about: true, words: 'image picture img photo screenshot картинка изображение рисунок скриншот фото', run: (_editor, actions) => actions.openImage() },
  { id: 'file', group: 'data', about: true, words: 'file attachment document pdf файл вложение документ', run: (_editor, actions) => actions.openFile() },
  { id: 'page', group: 'data', about: true, typed: '[[', words: 'link page wiki ссылка страница', run: (_editor, actions) => actions.openPageLink() },
  {
    id: 'person',
    group: 'data',
    about: true,
    typed: '@',
    words: 'person mention people notify человек упомянуть позвать участник',
    run: (editor) => {
      const { $from } = editor.state.selection;
      const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc');
      editor.chain().focus().insertContent(before === '' || /\s$/.test(before) ? '@' : ' @').run();
    },
  },
  { id: 'code', group: 'data', about: true, typed: '```', words: 'code block fence snippet command код команда', run: start('code') },
  { id: 'h2', group: 'text', typed: '##', words: 'h2 heading section title заголовок раздел', run: start('h2') },
  { id: 'h3', group: 'text', typed: '###', words: 'h3 heading subsection заголовок подзаголовок подраздел', run: start('h3') },
  { id: 'bullet', group: 'text', typed: '-', words: 'bullet list ul unordered список маркированный', run: start('bullet') },
  { id: 'ordered', group: 'text', typed: '1.', words: 'numbered ordered list ol steps нумерованный список шаги', run: start('ordered') },
  { id: 'task', group: 'text', typed: '[]', words: 'task todo checklist checkbox задачи чеклист галочки', run: start('task') },
  { id: 'quote', group: 'text', typed: '>', words: 'quote blockquote цитата', run: start('quote') },
  { id: 'rule', group: 'text', typed: '---', words: 'divider rule hr line separator разделитель линия черта', run: (editor) => void insertBlock(editor, { type: 'horizontalRule' }) },
  { id: 'note', group: 'notes', about: true, words: 'callout alert note info выноска примечание информация', run: start('note') },
  { id: 'tip', group: 'notes', about: true, words: 'callout alert tip success выноска совет подсказка', run: start('tip') },
  { id: 'warning', group: 'notes', about: true, words: 'callout alert warning выноска предупреждение внимание', run: start('warning') },
  { id: 'caution', group: 'notes', about: true, words: 'callout alert caution danger выноска опасно опасность', run: start('caution') },
  { id: 'mermaid', group: 'drawings', about: true, words: 'mermaid diagram flowchart sequence диаграмма схема', run: (_editor, actions) => actions.openMermaid() },
  { id: 'chart', group: 'drawings', about: true, words: 'chart graph bar line pie plot график диаграмма', run: (_editor, actions) => actions.openChart() },
];

/** Items matching what was typed after `/`, by name or word. */
export function filterBlockItems(query: string, labelOf: (item: BlockItem) => string): BlockItem[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return [...BLOCK_ITEMS];
  // Items whose name starts with what was typed come first, then words that
  // start with it, then anything that merely contains it.
  const rank = (item: BlockItem): number => {
    const label = labelOf(item).toLowerCase();
    const words = `${label} ${item.words} ${item.id}`.toLowerCase();
    if (label.startsWith(needle) || item.id.startsWith(needle)) return 0;
    if (words.split(/[\s-]+/).some((word) => word.startsWith(needle))) return 1;
    return words.includes(needle) ? 2 : -1;
  };
  return BLOCK_ITEMS.map((item, index) => ({ item, index, score: rank(item) }))
    .filter((entry) => entry.score >= 0)
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((entry) => entry.item);
}
