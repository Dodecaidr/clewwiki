import type { Editor, JSONContent } from '@tiptap/core';
import { Selection } from '@tiptap/pm/state';

import { setHints } from './hints';

/**
 * What an empty page can start from. A template is headings and empty places;
 * what goes where is said beside the places and is not part of the page.
 */

export const TEMPLATES = ['howto', 'decision', 'meeting', 'incident'] as const;
export type TemplateId = (typeof TEMPLATES)[number];

type Place = 'paragraph' | 'orderedList' | 'bulletList' | 'taskList';

/** The parts of each. The first has no heading: it opens the page. */
const PARTS: Record<TemplateId, Place[]> = {
  howto: ['paragraph', 'bulletList', 'orderedList', 'paragraph'],
  decision: ['paragraph', 'paragraph', 'bulletList', 'paragraph'],
  meeting: ['paragraph', 'bulletList', 'taskList', 'bulletList'],
  incident: ['paragraph', 'orderedList', 'paragraph', 'taskList'],
};

const place = (type: Place): JSONContent =>
  type === 'paragraph'
    ? { type }
    : { type, content: [{ type: type === 'taskList' ? 'taskItem' : 'listItem', content: [{ type: 'paragraph' }] }] };

/** `text('howto', 2, 'title')`: the words of a part, from the messages. */
export function applyTemplate(editor: Editor, id: TemplateId, text: (id: TemplateId, part: number, what: 'title' | 'hint') => string): void {
  const content = PARTS[id].flatMap((type, part): JSONContent[] => [
    ...(part === 0 ? [] : [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: text(id, part, 'title') }] }]),
    place(type),
  ]);
  editor
    .chain()
    .command(({ tr, state }) => {
      tr.replaceWith(0, state.doc.content.size, content.map((node) => state.schema.nodeFromJSON(node)));
      // Said here: `focus('start')` compares with where the caret was before the text.
      tr.setSelection(Selection.atStart(tr.doc));
      return true;
    })
    .focus()
    .run();
  setHints(
    editor,
    PARTS[id].map((_type, part) => text(id, part, 'hint')),
  );
}
