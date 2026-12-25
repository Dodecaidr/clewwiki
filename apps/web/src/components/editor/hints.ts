import { Extension } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

/**
 * Words shown in an empty place and never written into the page: what to do in
 * the line the caret is in, and what a template expects where.
 *
 * They are drawn by the style sheet from an attribute, so they are not part of
 * the document, of what is copied, or of what other people see.
 */

interface Hint {
  /** Before the empty block the words stand in. */
  pos: number;
  text: string;
}

interface HintState {
  hints: Hint[];
  focused: boolean;
}

const key = new PluginKey<HintState>('hints');

const isEmptyText = (node: ProseMirrorNode | null): boolean => node !== null && node.isTextblock && node.childCount === 0;

export function isEmptyPage(doc: ProseMirrorNode): boolean {
  return doc.childCount === 1 && doc.firstChild!.type.name === 'paragraph' && doc.firstChild!.childCount === 0;
}

function draw(state: EditorState, line: string): DecorationSet {
  const { hints, focused } = key.getState(state)!;
  const found = hints.map((hint) => {
    const node = state.doc.nodeAt(hint.pos)!;
    return Decoration.node(hint.pos, hint.pos + node.nodeSize, { class: 'hinted', 'data-hint': hint.text });
  });
  const { $from, empty } = state.selection;
  const here = $from.depth === 0 ? -1 : $from.before();
  if (
    empty &&
    focused &&
    $from.parent.type.name === 'paragraph' &&
    $from.parent.childCount === 0 &&
    // Not in a list or a table, where a line of advice would be wider than the place.
    $from.depth === 1 &&
    !isEmptyPage(state.doc) &&
    !hints.some((hint) => hint.pos === here)
  ) {
    found.push(Decoration.node(here, here + 2, { class: 'hinted', 'data-hint': line }));
  }
  // What is selected stays marked while a panel over the page has the focus.
  if (!focused && !empty && $from.parent.isTextblock) {
    found.push(Decoration.inline(state.selection.from, state.selection.to, { class: 'kept-selection' }));
  }
  return DecorationSet.create(state.doc, found);
}

export function createHints(line: () => string) {
  return Extension.create({
    name: 'hints',
    addProseMirrorPlugins: () => [
      new Plugin<HintState>({
        key,
        state: {
          init: () => ({ hints: [], focused: false }),
          apply(tr, before) {
            const meta = tr.getMeta(key) as Partial<HintState> | undefined;
            const focused = meta?.focused ?? before.focused;
            if (meta?.hints) return { hints: meta.hints, focused };
            if (!tr.docChanged) return focused === before.focused ? before : { ...before, focused };
            const hints = before.hints.flatMap((hint) => {
              const { pos, deleted } = tr.mapping.mapResult(hint.pos);
              return !deleted && isEmptyText(tr.doc.nodeAt(pos)) ? [{ ...hint, pos }] : [];
            });
            return { hints, focused };
          },
        },
        props: {
          decorations: (state) => draw(state, line()),
          handleDOMEvents: {
            focus: (view) => {
              view.dispatch(view.state.tr.setMeta(key, { focused: true }));
              return false;
            },
            blur: (view) => {
              view.dispatch(view.state.tr.setMeta(key, { focused: false }));
              return false;
            },
          },
        },
      }),
    ],
  });
}

/** Puts words into the empty places of the page, in the order the places stand in it. */
export function setHints(editor: Editor, texts: string[]): void {
  const hints: Hint[] = [];
  const left = [...texts];
  editor.state.doc.descendants((node, pos) => {
    if (isEmptyText(node) && left.length > 0) hints.push({ pos, text: left.shift()! });
  });
  editor.view.dispatch(editor.state.tr.setMeta(key, { hints }));
}
