import { Extension } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

/**
 * Finding and replacing words in the text. Only what is read is looked in: the
 * address behind a link is neither found nor changed.
 */

export interface FindQuery {
  text: string;
  whole: boolean;
}

export interface Match {
  from: number;
  to: number;
}

interface FindState {
  query: FindQuery;
  matches: Match[];
  current: number;
}

const NOTHING: FindState = { query: { text: '', whole: false }, matches: [], current: 0 };
const key = new PluginKey<FindState>('find');

/** More than anybody goes through one by one; `replaceAll` still takes every one. */
const MAX_DRAWN = 2_000;

export function findMatches(doc: ProseMirrorNode, query: FindQuery): Match[] {
  if (query.text === '') return [];
  const words = query.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(query.whole ? `(?<![\\p{L}\\p{N}_])${words}(?![\\p{L}\\p{N}_])` : words, 'giu');
  const matches: Match[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    // One character for whatever is not text, so that places in the string are places in the block.
    const text = node.textBetween(0, node.content.size, undefined, '\ufffc');
    for (const match of text.matchAll(pattern)) {
      matches.push({ from: pos + 1 + match.index, to: pos + 1 + match.index + match[0].length });
    }
    return false;
  });
  return matches;
}

export const Find = Extension.create({
  name: 'find',
  addProseMirrorPlugins: () => [
    new Plugin<FindState>({
      key,
      state: {
        init: () => NOTHING,
        apply(tr, before) {
          const meta = tr.getMeta(key) as Partial<FindState> | undefined;
          if (meta?.query) {
            if (meta.query.text === '') return NOTHING;
            const matches = findMatches(tr.doc, meta.query);
            // The first one from where the writer is.
            const next = matches.findIndex((match) => match.from >= tr.selection.from);
            return { query: meta.query, matches, current: Math.max(0, next) };
          }
          if (before.query.text === '') return before;
          if (tr.docChanged) {
            const matches = findMatches(tr.doc, before.query);
            return { ...before, matches, current: Math.max(0, Math.min(before.current, matches.length - 1)) };
          }
          return meta?.current === undefined ? before : { ...before, current: meta.current };
        },
      },
      props: {
        decorations(state) {
          const { matches, current } = key.getState(state)!;
          return DecorationSet.create(
            state.doc,
            matches.slice(0, MAX_DRAWN).map((match, index) => Decoration.inline(match.from, match.to, { class: index === current ? 'match match-now' : 'match' })),
          );
        },
      },
    }),
  ],
});

export const findState = (editor: Editor): FindState => key.getState(editor.state) ?? NOTHING;

function show(editor: Editor): void {
  const { matches, current } = findState(editor);
  const match = matches[current];
  if (!match) return;
  const { node } = editor.view.domAtPos(match.from);
  (node instanceof Element ? node : node.parentElement)?.scrollIntoView({ block: 'center' });
}

export function setFind(editor: Editor, query: FindQuery): void {
  editor.view.dispatch(editor.state.tr.setMeta(key, { query }));
  show(editor);
}

export function stepFind(editor: Editor, step: -1 | 1): void {
  const { matches, current } = findState(editor);
  if (matches.length === 0) return;
  editor.view.dispatch(editor.state.tr.setMeta(key, { current: (current + step + matches.length) % matches.length }));
  show(editor);
}

export function replaceFound(editor: Editor, text: string, all: boolean): number {
  const { matches, current } = findState(editor);
  const chosen = all ? matches : matches.slice(current, current + 1);
  if (chosen.length === 0) return 0;
  const { tr, schema } = editor.state;
  // From the end, so that the places before stay where they are.
  for (const { from, to } of [...chosen].reverse()) {
    // Written in the way the first letter it replaces was.
    const marks = tr.doc.resolve(from).nodeAfter?.marks ?? [];
    if (text === '') tr.delete(from, to);
    else tr.replaceWith(from, to, schema.text(text, marks));
  }
  editor.view.dispatch(tr);
  show(editor);
  return chosen.length;
}

/** Closes the search with the caret at what was found. */
export function endFind(editor: Editor): void {
  const { matches, current } = findState(editor);
  const match = matches[current];
  const { tr } = editor.state;
  if (match) tr.setSelection(TextSelection.create(tr.doc, match.from, match.to));
  editor.view.dispatch(tr.setMeta(key, { query: NOTHING.query }));
  editor.view.focus();
}
