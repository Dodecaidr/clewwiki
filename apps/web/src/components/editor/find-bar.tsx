'use client';

import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { EditorIcon } from './editor-icons';
import { endFind, findState, replaceFound, setFind, stepFind } from './find';
import { useNarrow } from './use-narrow';
import { Icon } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const field = 'field h-10 min-w-0 flex-[1_1_11rem] px-3 text-base sm:max-w-64';
const square = 'w-10 shrink-0 px-0';

/** Finding and replacing words, in a line under the tools. */
export function FindBar({ editor, onClose, onReplaced }: { editor: Editor; onClose: () => void; onReplaced: (count: number) => void }) {
  const t = useTranslations('editor');
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(() => {
    const { from, to } = editor.state.selection;
    const chosen = to - from < 100 ? editor.state.doc.textBetween(from, to, '\n') : '';
    return chosen.includes('\n') ? '' : chosen;
  });
  const [whole, setWhole] = useState(false);
  const [next, setNext] = useState('');
  const narrow = useNarrow();
  const [replacing, setReplacing] = useState(false);
  const { count, current } = useEditorState({
    editor,
    selector: ({ editor: now }) => ({ count: findState(now).matches.length, current: findState(now).current }),
  });

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  useEffect(() => {
    if (!editor.isDestroyed) setFind(editor, { text, whole });
  }, [editor, text, whole]);

  const close = () => {
    endFind(editor);
    onClose();
  };

  const what = (
    <input
      ref={input}
      value={text}
      aria-label={t('findWhat')}
      placeholder={t('findWhat')}
      autoComplete="off"
      onChange={(event) => setText(event.target.value)}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
        // The bar is inside the page form; Enter here must not publish the page.
        event.preventDefault();
        stepFind(editor, event.shiftKey ? -1 : 1);
      }}
      className={field}
    />
  );
  const found = (
    <span role="status" className="min-w-20 pl-1 text-sm">
      {text === '' ? null : count === 0 ? t('findNone') : t('findCount', { current: current + 1, count })}
    </span>
  );
  const steps = (
    <>
      <Button size="sm" variant="outline" className={square} aria-label={t('findPrevious')} disabled={count === 0} onClick={() => stepFind(editor, -1)}>
        <EditorIcon name="up" />
      </Button>
      <Button size="sm" variant="outline" className={square} aria-label={t('findNext')} disabled={count === 0} onClick={() => stepFind(editor, 1)}>
        <EditorIcon name="down" />
      </Button>
    </>
  );
  const wholeWord = (
    <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 px-1 text-sm">
      <input type="checkbox" checked={whole} onChange={(event) => setWhole(event.target.checked)} />
      {t('findWhole')}
    </label>
  );
  const replace = (
    <>
      <input
        value={next}
        aria-label={t('replaceWith')}
        placeholder={t('replaceWith')}
        autoComplete="off"
        onChange={(event) => setNext(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
          event.preventDefault();
          replaceFound(editor, next, false);
        }}
        className={field}
      />
      <Button size="sm" variant="outline" disabled={count === 0} onClick={() => replaceFound(editor, next, false)}>
        {t('replaceOne')}
      </Button>
      <Button size="sm" variant="outline" disabled={count === 0} onClick={() => {
        onReplaced(replaceFound(editor, next, true));
        // The button has nothing left to do, and cannot keep the focus.
        input.current?.focus();
      }}>
        {t('replaceAll', { count })}
      </Button>
    </>
  );
  const closing = (
    <Button size="sm" variant="ghost" className={`${square} ml-auto`} aria-label={t('findClose')} onClick={close}>
      <Icon name="close" className="size-5" />
    </Button>
  );

  return (
    <div
      role="search"
      aria-label={t('find')}
      className={cn('editor-row bg-secondary py-2', narrow ? 'grid gap-1.5' : 'flex flex-wrap items-center gap-2 border-t border-border')}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      {narrow ? (
        <>
          <div className="flex items-center gap-2">
            {what}
            {closing}
          </div>
          <div className="flex items-center gap-2">
            {steps}
            {found}
            <Button size="sm" variant="outline" className="ml-auto" aria-expanded={replacing} onClick={() => setReplacing(!replacing)}>
              {t('findReplace')}
            </Button>
          </div>
          {replacing ? <div className="flex flex-wrap items-center gap-2">{replace}</div> : null}
          {wholeWord}
        </>
      ) : (
        <>
          {what}
          {found}
          {steps}
          {wholeWord}
          {replace}
          {closing}
        </>
      )}
    </div>
  );
}
