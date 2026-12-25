'use client';

import type { BlockIssue } from '@clewwiki/content/blocks';
import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { useDeferredValue, useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, useTransition } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

import type { MarkdownStore } from './collab/use-session';
import type { SessionProvider } from './collab/provider';
import { anchorTo, FloatingPanel } from './floating-panel';
import type { Anchor } from './floating-panel';
import { HelpDialog } from './help-dialog';
import { ImportDialog } from './import-dialog';
import { keys } from './keys';
import type { ParsedMarkdown } from './markdown-bridge';
import { markdownKey } from './markdown-keys';
import { MenuLine, MenuRow } from './menu-row';
import { NoticeList } from './notices';
import { useNarrow } from './use-narrow';
import type { EditorPlace, VisualEditorHandle } from './visual-editor';
import { Icon } from '@/components/icons';
import { MentionTextarea } from '@/components/mentions/mention-textarea';
import { PageBody } from '@/components/page-body';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/card';
import { cn } from '@/lib/utils';

/**
 * The page body field: a visual editor and a Markdown tab over one stored
 * Markdown string.
 *
 * The visual editor stays where it is while the Markdown tab is open, so that
 * one undo history covers what is typed in both: text typed as Markdown goes
 * into its document as an edit of that document.
 */

const VisualEditor = dynamic(() => import('./visual-editor'), { ssr: false, loading: () => <EditorLoading /> });

function EditorLoading() {
  const t = useTranslations('editor');
  return <p className="py-4 text-muted-foreground">{t('loadingEditor')}</p>;
}

export type EditorMode = 'visual' | 'markdown';

/** A live session to edit the body in. The shared document is then the truth. */
export interface BodySession {
  provider: SessionProvider;
  parsed: ParsedMarkdown;
  /** False while the session is paused: what is typed could not be sent. */
  editable: boolean;
  /** True when nobody else is in the session. */
  alone: boolean;
  applyMarkdown: (markdown: string) => void;
  markdown: MarkdownStore;
}

const NO_STORE: MarkdownStore = { subscribe: () => () => undefined, getSnapshot: () => '' };
/** How long after a key in the Markdown tab the text goes into the shared document. */
const SHARE_AFTER_MS = 300;
/** The longest it waits there while the typing goes on. */
const SHARE_WITHIN_MS = 1_000;

export interface BodyEditorHandle {
  /** The text as it is on the screen right now; the hidden field is brought up to date with it. */
  flush: () => string;
  /** Puts the caret back where it was. */
  focus: () => void;
  /** Makes the page say this instead, as one edit. */
  replace: (markdown: string) => void;
}

export function BodyEditor({
  name,
  initialBody,
  serverIssues,
  onBodyChange,
  handleRef,
  renderPreview,
  session,
  place,
  onUploading,
  onUnshared,
  templates = false,
  toolsSlot,
  moreSlot,
  moreRows,
}: {
  name: string;
  initialBody: string;
  /** Chart and diagram blocks the server refused on the last save. */
  serverIssues: BlockIssue[];
  onBodyChange: (body: string) => void;
  handleRef: React.RefObject<BodyEditorHandle | null>;
  renderPreview: (markdown: string) => Promise<string>;
  session?: BodySession;
  place?: EditorPlace;
  onUploading?: (count: number) => void;
  /** Whether something typed as Markdown has yet to reach the shared document. */
  onUnshared?: (waiting: boolean) => void;
  /** Offers something to start from while the page is empty. */
  templates?: boolean;
  /** Where the tools go when the form has a bar of its own; undefined when it has none. */
  toolsSlot?: HTMLElement | null;
  /** Where the button with everything else goes on a phone. */
  moreSlot?: HTMLElement | null;
  /** What the form adds to that menu; `close` shuts it. */
  moreRows?: (close: () => void) => ReactNode;
}) {
  const t = useTranslations('editor');
  const narrow = useNarrow();
  const hintId = useId();
  const issuesId = useId();
  const [mode, setMode] = useState<EditorMode>('visual');
  const [toolbarSlot, setToolbarSlot] = useState<HTMLElement | null>(null);
  const [findSlot, setFindSlot] = useState<HTMLElement | null>(null);
  const [finding, setFinding] = useState(false);
  const [helping, setHelping] = useState(false);
  const [importing, setImporting] = useState(false);
  const [more, setMore] = useState<Anchor | null>(null);
  const [body, setBody] = useState(initialBody);
  const [unsafe, setUnsafe] = useState(false);
  const [beside, setBeside] = useState(true);
  const [preview, setPreview] = useState('');
  const [rendering, startRendering] = useTransition();
  const visualRef = useRef<VisualEditorHandle | null>(null);
  const hiddenRef = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLTextAreaElement | null>(null);
  /** Typed as Markdown and not yet in the shared document. */
  const [unshared, setUnshared] = useState<{ text: string; since: number } | null>(null);
  const waits = useEffectEvent((waiting: boolean) => onUnshared?.(waiting));
  useEffect(() => waits(unshared !== null), [unshared]);

  // With somebody else in the session the Markdown tab shows the shared
  // document and cannot be typed in: a text area has no way to merge what two
  // people type, and the visual tab does.
  const store = session?.markdown ?? NO_STORE;
  const sharedMarkdown = useSyncExternalStore(store.subscribe, store.getSnapshot, () => '');
  const locked = session !== undefined && (!session.alone || !session.editable);
  const shownBody = locked ? sharedMarkdown : body;

  const deferredBody = useDeferredValue(shownBody);
  const [liveIssues, setLiveIssues] = useState<BlockIssue[]>([]);
  // After an edit the server's list is out of date; the live check replaces it.
  const issues = deferredBody === initialBody && serverIssues.length > 0 ? serverIssues : liveIssues;
  useEffect(() => {
    let cancelled = false;
    // The same check the server runs on save, loaded on demand so the Markdown
    // parser is not part of the page's first load.
    const timer = setTimeout(() => {
      void import('@clewwiki/content/blocks').then(({ validateContentBlocks }) => {
        if (!cancelled) setLiveIssues(validateContentBlocks(deferredBody));
      });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [deferredBody]);

  const update = (next: string) => {
    setBody(next);
    onBodyChange(next);
  };

  /** Puts Markdown into the document. False when the document cannot give it back as written. */
  const hand = (next: string): boolean => {
    setUnshared(null);
    try {
      if (visualRef.current) return visualRef.current.setMarkdown(next);
      session?.applyMarkdown(next);
      return true;
    } catch (error) {
      console.error('[editor] the Markdown could not be shown', error);
      return false;
    }
  };
  const share = useEffectEvent((next: string) => void hand(next));
  useEffect(() => {
    if (unshared === null) return;
    // When the field closes, because somebody came in or the page is held, what
    // was typed before that goes in at once: it is on no other screen.
    const wait = locked ? 0 : Math.min(SHARE_AFTER_MS, unshared.since + SHARE_WITHIN_MS - Date.now());
    const timer = setTimeout(() => share(unshared.text), Math.max(0, wait));
    // Straight into the document, ahead of the session's own listener, which
    // sends it: by way of the editor it would get there after the page is gone.
    const gone = () => {
      try {
        session?.applyMarkdown(unshared.text);
      } catch (error) {
        console.error('[editor] the Markdown was not taken over', error);
      }
    };
    window.addEventListener('beforeunload', gone, { capture: true });
    window.addEventListener('pagehide', gone, { capture: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener('beforeunload', gone, { capture: true });
      window.removeEventListener('pagehide', gone, { capture: true });
    };
  }, [unshared, locked, session]);
  // The session can end under the field: the text goes into its document, which is what is compared then.
  const last = useEffectEvent(() => {
    if (unshared === null) return;
    try {
      session?.applyMarkdown(unshared.text);
    } catch (error) {
      console.error('[editor] the Markdown was not taken over', error);
    }
    onUnshared?.(false);
  });
  useEffect(() => () => last(), []);
  const typeMarkdown = (next: string) => {
    update(next);
    if (session) setUnshared((before) => ({ text: next, since: before?.since ?? Date.now() }));
  };

  useEffect(() => {
    handleRef.current = {
      flush: () => {
        let current: string;
        if (mode === 'visual' && visualRef.current) current = visualRef.current.getMarkdown();
        else if (locked) {
          if (unshared !== null) hand(unshared.text);
          current = store.getSnapshot();
        } else {
          // Typed by hand, it becomes part of the shared document before it is
          // saved, or the next person in would be shown the text from before it.
          if (session) hand(body);
          current = body;
        }
        if (hiddenRef.current) hiddenRef.current.value = JSON.stringify(current);
        if (current !== body) update(current);
        return current;
      },
      focus: () => {
        if (mode === 'visual') visualRef.current?.focus();
        else field.current?.focus({ preventScroll: true });
      },
      replace: (next) => {
        const kept = hand(next);
        update(next);
        if (!kept) {
          setUnsafe(true);
          setMode('markdown');
        }
      },
    };
  });

  useEffect(() => {
    if (!beside || mode !== 'markdown') return;
    const timer = setTimeout(
      () =>
        startRendering(async () => {
          setPreview(await renderPreview(shownBody));
        }),
      250,
    );
    return () => clearTimeout(timer);
  }, [beside, shownBody, mode, renderPreview]);

  // The field is as tall as its text: the page scrolls, not a box in it.
  useLayoutEffect(() => {
    const element = field.current;
    if (!element || mode !== 'markdown') return;
    const { scrollY } = window;
    element.style.height = 'auto';
    element.style.height = `${element.scrollHeight + 2}px`;
    if (window.scrollY !== scrollY) window.scrollTo({ top: scrollY, behavior: 'instant' });
  }, [shownBody, mode, beside]);

  const switchTo = (next: EditorMode) => {
    if (next === mode) return;
    if (next === 'markdown') {
      if (visualRef.current) update(visualRef.current.getMarkdown());
      setFinding(false);
    } else if (!locked) {
      // Changed there, the page would be written differently from how it is now.
      if (!hand(body)) {
        setUnsafe(true);
        return;
      }
    }
    setUnsafe(false);
    setMode(next);
  };

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (document.querySelector('dialog[open]')) return;
    const command = (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey;
    if (command && event.code === 'KeyF' && mode === 'visual' && findSlot) {
      event.preventDefault();
      setFinding(true);
      findSlot.querySelector('input')?.select();
    } else if (command && event.code === 'Slash') {
      event.preventDefault();
      setHelping(true);
    } else if (event.altKey && event.code === 'F10') {
      event.preventDefault();
      document.querySelector<HTMLElement>('[data-tool][tabindex="0"]')?.focus();
    }
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey(event);
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, []);

  const other = mode === 'visual' ? 'markdown' : 'visual';
  const close = () => setMore(null);
  const moreButton = narrow ? (
    <>
      <Button size="sm" variant="outline" className="w-11 px-0" aria-label={t('toolsMore')} aria-haspopup="menu" aria-expanded={more !== null} onClick={(event) => {
        const anchor = anchorTo(event.currentTarget);
        setMore(() => anchor);
      }}>
        <Icon name="more" className="size-5" />
      </Button>
      {more ? (
        <FloatingPanel anchor={more} label={t('toolsMore')} role="menu" width={320} onClose={close}>
          {moreRows?.(close)}
          {mode === 'visual' ? (
            <>
              <MenuRow icon="find" name={t('find')} onChoose={() => (close(), setFinding(true))} />
              <MenuRow icon="redo" name={t('redoLong')} onChoose={() => (close(), visualRef.current?.run('redo'))} />
            </>
          ) : null}
          <MenuRow icon="markdown" name={t(other === 'markdown' ? 'showMarkdown' : 'showText')} onChoose={() => (close(), switchTo(other))} />
          <MenuLine />
          {mode === 'visual' ? (
            <>
              <MenuRow icon="strike" name={t('strike')} onChoose={() => (close(), visualRef.current?.run('strike'))} />
              <MenuRow icon="code" name={t('inlineCode')} onChoose={() => (close(), visualRef.current?.run('code'))} />
              <MenuLine />
            </>
          ) : null}
          <MenuRow icon="table" name={t('importTable')} about={t('importAbout')} onChoose={() => (close(), setImporting(true))} />
        </FloatingPanel>
      ) : null}
    </>
  ) : null;

  const tools = (
    <>
      {narrow ? null : (
        <div className="editor-row flex min-h-12.5 items-center justify-between gap-4">
          <div ref={setToolbarSlot} data-tools hidden={mode !== 'visual'} className="@container min-w-0 flex-1" />
          {mode === 'markdown' ? (
            <div className="-ml-2.5 flex items-center *:first:pl-2.5">
              <button type="button" aria-pressed={beside} onClick={() => setBeside(!beside)} className="editor-tool">
                {t('previewBeside')}
              </button>
              <button type="button" disabled={locked} onClick={() => setImporting(true)} className="editor-tool">
                {t('importFile')}
              </button>
            </div>
          ) : null}
          <div role="group" aria-label={t('tabsLabel')} className="seg shrink-0">
            {(['visual', 'markdown'] as const).map((value) => (
              <button key={value} type="button" aria-pressed={mode === value} onClick={() => switchTo(value)}>
                {t(value === 'visual' ? 'tabVisual' : 'tabMarkdown')}
              </button>
            ))}
          </div>
        </div>
      )}
      <div ref={setFindSlot} hidden={mode !== 'visual'} />
      <NoticeList />
    </>
  );

  return (
    <div className={cn('editor', toolsSlot === undefined && 'editor-plain')}>
      {toolsSlot === undefined ? (
        <div className="sticky top-0 z-20 border-y border-foreground bg-background max-sm:flex max-sm:justify-end max-sm:py-2">
          {tools}
          {moreButton}
        </div>
      ) : (
        <>
          {toolsSlot ? createPortal(tools, toolsSlot) : null}
          {moreSlot && moreButton ? createPortal(moreButton, moreSlot) : null}
        </>
      )}

      <ImportDialog
        open={importing}
        onCancel={() => setImporting(false)}
        onInsert={(markdown) => {
          setImporting(false);
          // In the visual tab it lands at the cursor; in the Markdown tab, at the end.
          if (mode === 'visual' && visualRef.current?.insertMarkdown(markdown)) return;
          typeMarkdown(body.trim() === '' ? markdown : `${body.replace(/\s+$/, '')}\n\n${markdown}\n`);
        }}
      />
      {helping ? <HelpDialog onClose={() => setHelping(false)} /> : null}

      {/* JSON-encoded: a browser rewrites line breaks in submitted fields to
          CRLF, and the stored Markdown must arrive byte for byte. */}
      <input ref={hiddenRef} type="hidden" name={name} value={JSON.stringify(body)} />
      <input type="hidden" name={`${name}Encoding`} value="json" />

      {unsafe ? <Alert className="mb-5">{t('modeUnsafe')}</Alert> : null}

      <div hidden={mode !== 'visual'}>
        <VisualEditor
          markdown={initialBody}
          handleRef={visualRef}
          // Typed as Markdown, the text is the field's until the tab is left.
          onChange={(next) => (mode === 'visual' || locked ? update(next) : undefined)}
          onReady={() => undefined}
          onUnsafe={() => {
            setUnsafe(true);
            setMode('markdown');
          }}
          session={session ? { provider: session.provider, parsed: session.parsed, editable: session.editable } : undefined}
          toolbarSlot={mode === 'visual' ? toolbarSlot : null}
          docked={narrow && mode === 'visual'}
          findSlot={findSlot}
          finding={finding}
          onFinding={setFinding}
          onImport={() => setImporting(true)}
          onHelp={() => setHelping(true)}
          place={place}
          onUploading={onUploading}
          templates={templates}
          ariaLabel={t('body')}
          describedBy={`${hintId}${issues.length > 0 ? ` ${issuesId}` : ''}`}
        />
      </div>

      {mode === 'markdown' ? (
        <div className={cn('grid gap-x-8 gap-y-6', beside && 'lg:grid-cols-2')}>
          <div className="min-w-0">
            <label htmlFor="body" className="mb-2 block text-sm font-semibold">
              {t('tabMarkdown')}
            </label>
            {locked ? <Alert className="mb-3">{t('markdownLocked')}</Alert> : null}
            <MentionTextarea
              id="body"
              ref={field}
              aria-describedby={`${hintId}${issues.length > 0 ? ` ${issuesId}` : ''}`}
              aria-invalid={issues.length > 0}
              value={shownBody}
              readOnly={locked}
              onChange={(event) => typeMarkdown(event.target.value)}
              onKeyDown={(event) => {
                if (!locked && markdownKey(event.nativeEvent, event.currentTarget)) event.preventDefault();
              }}
              spellCheck={false}
              className="field wide min-h-120 w-full resize-none overflow-hidden p-4 font-mono text-sm leading-relaxed"
            />
          </div>
          {beside ? (
            <section aria-label={t('previewTitle')} className="min-w-0">
              <h2 className="mb-2 text-sm font-semibold">{t('previewTitle')}</h2>
              <div className="editor-preview border-t-2 border-foreground pt-4">
                {rendering && preview === '' ? <p className="text-muted-foreground">{t('previewLoading')}</p> : <PageBody html={preview} />}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}

      <p id={hintId} className="sr-only">
        {t(mode === 'visual' ? 'bodyHintVisual' : 'bodyHintMarkdown', { key: keys('Alt+F10') })}
      </p>

      {issues.length > 0 ? (
        <div id={issuesId} role="alert" className="mt-6 border-2 border-destructive px-4 py-3.5">
          <p className="font-semibold">{t('blockIssuesTitle')}</p>
          <ul className="mt-1 grid list-disc gap-1 pl-5">
            {issues.flatMap((issue) =>
              issue.errors.slice(0, 5).map((error, index) => (
                <li key={`${issue.block_index}-${index}`}>
                  {t('blockIssue', {
                    kind: issue.language === 'chart' ? t('blockKindChart') : t('blockKindMermaid'),
                    index: issue.block_index + 1,
                    line: issue.line,
                  })}{' '}
                  {error.path ? <code className="font-mono text-sm">{error.path}</code> : null}
                  {error.path ? ': ' : null}
                  {error.message}
                </li>
              )),
            )}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
