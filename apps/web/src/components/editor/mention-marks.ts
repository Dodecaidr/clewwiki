import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

import { splitMentions } from '@/lib/mentions/parse';

/** One `@[Ada Lovelace]` in the text. */
export interface MentionRange {
  from: number;
  to: number;
}

/** The names written in brackets, wherever they are not code. */
export function bracketedMentions(doc: ProseMirrorNode): MentionRange[] {
  const found: MentionRange[] = [];
  doc.descendants((node, pos) => {
    if (node.type.spec.code) return false;
    if (!node.isText || node.marks.some((mark) => mark.type.spec.code || mark.type.name === 'link')) return true;
    let at = pos;
    for (const part of splitMentions(node.text!)) {
      if (part.name !== null && part.text.startsWith('@[')) found.push({ from: at, to: at + part.text.length });
      at += part.text.length;
    }
    return false;
  });
  return found;
}

function draw(state: EditorState): DecorationSet {
  const { from, to } = state.selection;
  const drawn = bracketedMentions(state.doc).flatMap((mention) => {
    const name = Decoration.inline(mention.from, mention.to, { class: 'mentioned' });
    // With the caret inside, the text is shown as it is written: it is being edited.
    if (from < mention.to && to > mention.from) return [name];
    return [
      name,
      Decoration.inline(mention.from + 1, mention.from + 2, { class: 'mention-bracket' }),
      Decoration.inline(mention.to - 1, mention.to, { class: 'mention-bracket' }),
    ];
  });
  return DecorationSet.create(state.doc, drawn);
}

/** Shows `@[Ada Lovelace]` as readers will see it, without the brackets. The text itself stays as it is. */
export const MentionMarks = Extension.create({
  name: 'mentionMarks',
  addProseMirrorPlugins: () => [new Plugin({ props: { decorations: draw } })],
});
