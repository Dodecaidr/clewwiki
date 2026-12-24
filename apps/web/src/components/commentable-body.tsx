'use client';

import { useActionState, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { KeyboardEvent } from 'react';

import { MentionTextarea } from '@/components/mentions/mention-textarea';
import { openCommentAction } from '@/app/spaces/comment-actions';
import type { CommentFormState } from '@/app/spaces/comment-actions';
import { PageBody } from '@/components/page-body';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/card';

interface Row {
  index: number;
  top: number;
  /** Where the paragraph ends, so the button stands by it and not at the far edge. */
  left: number;
  /** How the paragraph begins, for whoever hears the buttons and does not see them. */
  words: string;
}

interface Composing {
  index: number;
  excerpt: string;
  /** The last successful post when the sheet was opened; a newer one closes it. */
  openedAfter: number | undefined;
}

const initialState: CommentFormState = {};

function startOf(element: HTMLElement): string {
  const words = (element.textContent ?? '').slice(0, 200);
  // A paragraph may be a picture and nothing else.
  const text = (words.trim() === '' ? (element.querySelector('img')?.alt ?? '') : words).replace(/\s+/g, ' ').trim();
  return text.length > 50 ? `${text.slice(0, 49)}…` : text;
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Brings a thread, or a paragraph, into view and hands it the focus. */
export function revealElement(element: HTMLElement | null): void {
  if (!element) return;
  element.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
  if (!element.hasAttribute('tabindex')) element.setAttribute('tabindex', '-1');
  element.focus({ preventScroll: true });
}

/**
 * A page body with a gutter of comment buttons, one per paragraph.
 *
 * The body is server-rendered HTML this component does not own, so nothing is
 * inserted into it. The server marked the elements a comment can attach to
 * (`data-block`); this measures where they are and draws the buttons beside
 * them, in a gutter of their own. A paragraph that already has comments shows
 * their number all the time and leads to the thread; the rest show a button
 * while the pointer is over them or the button has the focus.
 *
 * The form is a sheet at the bottom of the window rather than something opened
 * between two paragraphs: it cannot shift the text the reader is commenting on.
 */
export function CommentableBody({
  html,
  pageId,
  version,
  threadsByBlock,
}: {
  html: string;
  pageId: string;
  version: number;
  /** Unresolved thread ids per block index, oldest first. */
  threadsByBlock: Record<string, string[]>;
}) {
  const t = useTranslations('comments');
  const tc = useTranslations('common');
  const wrapper = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [hovered, setHovered] = useState<number | null>(null);
  const [stop, setStop] = useState<number | null>(null);
  const [draft, setComposing] = useState<Composing | null>(null);
  const [state, action, pending] = useActionState(openCommentAction, initialState);
  // Closed by the post succeeding, derived rather than set from an effect.
  const composing = draft && draft.openedAfter === state.savedAt ? draft : null;

  const measure = useCallback(() => {
    const root = wrapper.current;
    if (!root) return;
    const origin = root.getBoundingClientRect();
    setRows(
      Array.from(root.querySelectorAll<HTMLElement>('[data-block]')).map((element) => {
        const box = element.getBoundingClientRect();
        return { index: Number(element.dataset.block), top: box.top - origin.top, left: Math.min(box.right + 8, origin.right - 26) - origin.left, words: startOf(element) };
      }),
    );
  }, []);

  // Diagrams render after mount and fonts arrive late; both move paragraphs.
  useEffect(() => {
    measure();
    const root = wrapper.current;
    if (!root || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, [html, measure]);

  // The paragraph being commented on is outlined for as long as the sheet is open.
  useEffect(() => {
    const root = wrapper.current;
    if (!root || !composing) return;
    const target = root.querySelector<HTMLElement>(`[data-block="${composing.index}"]`);
    target?.classList.add('comment-target');
    return () => target?.classList.remove('comment-target');
  }, [composing]);

  const blockAt = (target: EventTarget | null): number | null => {
    const element = target instanceof Element ? target.closest<HTMLElement>('[data-block]') : null;
    return element ? Number(element.dataset.block) : null;
  };

  const startComposing = (index: number) => {
    const element = wrapper.current?.querySelector<HTMLElement>(`[data-block="${index}"]`);
    const text = (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
    setComposing({
      index,
      excerpt: text.length > 160 ? `${text.slice(0, 159)}…` : text,
      openedAfter: state.savedAt,
    });
  };

  /** Closes the form and goes back to the button it was opened with. */
  const stopComposing = (index: number) => {
    setComposing(null);
    wrapper.current?.querySelector<HTMLElement>(`[data-comments-of="${index}"]`)?.focus();
  };

  // Once it is posted the form is gone: back to the paragraph it was about.
  const posted = draft && !composing ? draft.index : null;
  useEffect(() => {
    if (posted !== null) wrapper.current?.querySelector<HTMLElement>(`[data-comments-of="${posted}"]`)?.focus();
  }, [posted, state.savedAt]);

  const tabStop = rows.some((row) => row.index === stop) ? stop : rows[0]?.index;
  const walk = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) return;
    const buttons = [...event.currentTarget.querySelectorAll('button')];
    const next = buttons[buttons.indexOf(event.target as HTMLButtonElement) + step];
    if (!next) return;
    event.preventDefault();
    next.focus();
  };

  return (
    <div
      ref={wrapper}
      className="relative"
      onMouseOver={(event) => setHovered(blockAt(event.target))}
      onMouseLeave={() => setHovered(null)}
    >
      <PageBody html={html} />
      <p role="status" className="sr-only">
        {posted === null ? '' : t('posted')}
      </p>

      <div className="absolute left-0 top-0 h-0 w-0" aria-label={t('gutterLabel')} role="group" onKeyDown={walk}>
        {rows.map((row) => {
          const threads = threadsByBlock[String(row.index)] ?? [];
          const visible = threads.length > 0 || hovered === row.index || composing?.index === row.index;
          return (
            <button
              key={row.index}
              type="button"
              data-comments-of={row.index}
              style={{ top: row.top, left: row.left }}
              // A page has hundreds of paragraphs, so together they are one
              // stop of the Tab key and the arrows go between them.
              tabIndex={row.index === tabStop ? 0 : -1}
              onFocus={() => setStop(row.index)}
              onMouseEnter={() => setHovered(row.index)}
              onClick={() =>
                threads.length > 0
                  ? revealElement(document.getElementById(`thread-${threads[0]}`))
                  : startComposing(row.index)
              }
              aria-label={
                threads.length > 0
                  ? t('gutterOpenThreadsOf', { count: threads.length, words: row.words })
                  : row.words === ''
                    ? t('gutterAdd')
                    : t('gutterAddTo', { words: row.words })
              }
              title={threads.length > 0 ? t('gutterOpenThreads', { count: threads.length }) : t('gutterAdd')}
              className={`absolute flex h-6 min-w-6 items-center justify-center border px-1 text-sm tabular-nums transition-opacity focus-visible:opacity-100 motion-reduce:transition-none ${
                threads.length > 0
                  ? 'border-foreground bg-foreground font-bold text-background'
                  : 'border-foreground bg-background'
              } ${visible ? 'opacity-100' : 'opacity-0'}`}
            >
              {threads.length > 0 ? threads.length : '+'}
            </button>
          );
        })}
      </div>

      {composing ? (
        <form
          action={action}
          aria-label={t('composeLabel')}
          onKeyDown={(event) => {
            // The list of names takes the key first; words already written are not thrown away by it.
            if (event.key !== 'Escape' || event.defaultPrevented) return;
            if (new FormData(event.currentTarget).get('body') === '') stopComposing(composing.index);
          }}
          className="fixed inset-x-4 bottom-4 z-20 mx-auto grid max-w-xl gap-3 border-2 border-foreground bg-background p-5"
        >
          <input type="hidden" name="pageId" value={pageId} />
          <input type="hidden" name="version" value={version} />
          <input type="hidden" name="blockIndex" value={composing.index} />
          <p className="text-sm text-muted-foreground">{t('composeAbout')}</p>
          <blockquote className="border-l-2 border-foreground pl-3 text-sm">{composing.excerpt}</blockquote>
          {state.error ? (
            <Alert tone="error">
              {state.error === 'rate_limited' ? t('errorRateLimited') : (state.message ?? t('errorGeneric'))}
            </Alert>
          ) : null}
          <label className="sr-only" htmlFor="comment-compose">
            {t('bodyLabel')}
          </label>
          <MentionTextarea
            id="comment-compose"
            name="body"
            required
            rows={3}
            autoFocus
            placeholder={t('bodyPlaceholder')}
            className="field w-full px-3 py-2.5 text-base"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" disabled={pending}>
              {pending ? tc('loading') : t('submit')}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => stopComposing(composing.index)}>
              {tc('cancel')}
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
