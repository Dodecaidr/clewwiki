'use client';

import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

interface Heading {
  pos: number;
  text: string;
}

/** The headings of the page being written, on the thread beside it. */
export function Outline({ editor }: { editor: Editor }) {
  const t = useTranslations('editor');
  const headings = useEditorState({
    editor,
    selector: ({ editor: now }) => {
      const found: Heading[] = [];
      now.state.doc.forEach((node, pos) => {
        if (node.type.name === 'heading' && Number(node.attrs.level) <= 2 && node.textContent.trim() !== '') found.push({ pos, text: node.textContent });
      });
      return found;
    },
  });
  const [current, setCurrent] = useState(-1);

  useEffect(() => {
    let waiting = 0;
    const look = () => {
      cancelAnimationFrame(waiting);
      waiting = requestAnimationFrame(() => {
        if (editor.isDestroyed) return;
        // While somebody writes, their place is where the caret is; while they read, what they see.
        if (editor.view.hasFocus()) {
          const { from } = editor.state.selection;
          const caret = editor.view.coordsAtPos(from);
          if (caret.bottom > 0 && caret.top < window.innerHeight) {
            setCurrent(headings.filter(({ pos }) => pos <= from).length - 1);
            return;
          }
        }
        // Counted from under the bars: the last heading that has come up to them.
        const line = window.innerHeight / 3;
        let last = -1;
        headings.forEach(({ pos }, index) => {
          const dom = editor.view.nodeDOM(pos);
          if (dom instanceof Element && dom.getBoundingClientRect().top < line) last = index;
        });
        setCurrent(last);
      });
    };
    look();
    window.addEventListener('scroll', look, { passive: true });
    editor.on('selectionUpdate', look);
    editor.on('focus', look);
    return () => {
      cancelAnimationFrame(waiting);
      window.removeEventListener('scroll', look);
      editor.off('selectionUpdate', look);
      editor.off('focus', look);
    };
  }, [editor, headings]);

  return (
    <nav aria-label={t('outline')} className="editor-outline">
      <ol>
        {headings.map((heading, index) => (
          <li key={heading.pos}>
            <button
              type="button"
              aria-current={index === current ? 'true' : undefined}
              onClick={() => {
                editor.chain().setTextSelection(heading.pos + 1).focus(undefined, { scrollIntoView: false }).run();
                const dom = editor.view.nodeDOM(heading.pos);
                if (dom instanceof Element) dom.scrollIntoView({ block: 'start' });
              }}
            >
              {heading.text}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
