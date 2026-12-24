'use client';

import Link from 'next/link';
import { unstable_rethrow } from 'next/navigation';
import { useActionState, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useFormatter, useTranslations } from 'next-intl';

import { createPageAction, renderPreviewAction, updatePageAction } from './actions';
import type { PageFormState } from './actions';
import { useEditLease } from './use-edit-lease';
import { Breadcrumbs } from '@/components/breadcrumbs';
import { titleSize } from '@/components/page-head';
import { Mark } from '@/components/who';
import { Button, buttonVariants } from '@/components/ui/button';
import { Alert } from '@/components/ui/card';
import { Field, Input, Select } from '@/components/ui/field';
import { BodyEditor } from '@/components/editor/body-editor';
import type { BodyEditorHandle, BodySession } from '@/components/editor/body-editor';
import { useLiveSession } from '@/components/editor/collab/use-session';
import { LeaveDialog } from '@/components/editor/leave-dialog';
import { useUnsavedChangesGuard } from '@/components/editor/use-unsaved-changes';
import { dropDraft, saveDraft } from '@/lib/pages/drafts';
import { randomId } from '@/lib/random-id';
import { lastSegment, slugifySegment } from '@/lib/pages/paths';
import { generateSegment } from '@/lib/pages/slug';
import { spaceHref, spacePageHref, spacePageMoveHref, spacePageVersionHref } from '@/lib/spaces/urls';
import { formatDateTime } from '@/lib/utils';

export interface PageFormParent {
  id: string;
  title: string;
  path: string;
  /** How deep the page sits in the tree, for indenting the picker. */
  depth: number;
  kind: 'technical' | 'human';
}

export interface PageFormProps {
  mode: 'create' | 'edit';
  /** The space the page is created in; pages never change space. */
  spaceKey: string;
  spaceName: string;
  parents: PageFormParent[];
  initial: {
    pageId?: string;
    baseContentHash?: string;
    /** The version being edited, to come back to. */
    version?: number;
    title: string;
    /** The page's current last path segment when editing; empty when creating. */
    segment: string;
    parentId: string;
    kind: 'technical' | 'human';
    summary: string;
    body: string;
  };
  cancelHref: string;
  /** What the reader should know before writing, drawn above the title. */
  notice?: ReactNode;
  /** Where the browser keeps a new page while it is being written. */
  draft?: { id: string; storageKey: string };
}

const initialState: PageFormState = {};

/** Room in the bar for the note about the change; without it the note sits under the text. */
const WIDE = '(min-width: 64rem)';
const isWide = (): boolean => window.matchMedia(WIDE).matches;
function watchWide(changed: () => void): () => void {
  const query = window.matchMedia(WIDE);
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
}

/**
 * The path a page will get, as the server will build it: the parent's path, then
 * the typed segment or, failing that, the fallback. On create the fallback is
 * the segment generated from the title; on edit it is the page's current
 * segment. `invalid` when a typed segment has nothing a segment can be made of,
 * `null` when there is nothing to show yet. A taken generated path is numbered
 * by the server, which the preview does not try to predict.
 */
function previewPath(
  parents: PageFormParent[],
  parentId: string,
  segment: string,
  fallback: string,
): string | 'invalid' | null {
  const parent = parents.find((candidate) => candidate.id === parentId);
  let last: string;
  if (segment.trim() !== '') {
    last = slugifySegment(segment);
    if (last === '') return 'invalid';
  } else {
    last = fallback;
  }
  if (last === '') return null;
  return `${parent ? parent.path : ''}/${last}`;
}

/**
 * The page editor.
 *
 * The body is edited visually or as Markdown, and stored as Markdown either
 * way: the stored form is what agents read and what exports carry, so the
 * visual editor is a view onto it rather than a second format. A page opened
 * and saved without edits is handed back byte for byte.
 */
export function PageForm({ mode, spaceKey, spaceName, parents, initial, cancelHref, notice, draft }: PageFormProps) {
  const t = useTranslations('editor');
  const tc = useTranslations('common');
  const ts = useTranslations('spaces');
  const format = useFormatter();

  const action = mode === 'create' ? createPageAction : updatePageAction;
  const draftRef = useRef(draft);
  /** The id a new page is to have: the same however many times this form is sent. */
  const newId = useRef<string | null>(null);
  const [state, formAction, pending] = useActionState(async (previous: PageFormState, data: FormData): Promise<PageFormState> => {
    if (mode === 'create') data.set('newId', (newId.current ??= randomId()));
    try {
      return await action(previous, data);
    } catch (error) {
      // Being sent on to the page is how a new one says it was created. Only then
      // is the copy in the browser no longer needed.
      const kept = draftRef.current;
      if (kept && String((error as { digest?: unknown } | null)?.digest).startsWith('NEXT_REDIRECT')) {
        dropDraft(window.localStorage, kept.storageKey, kept.id);
      }
      unstable_rethrow(error);
      // Everything else is a request that did not get through. The form stays,
      // with all that is in it, instead of giving way to an error page.
      console.error('[pages] the form was not sent', error);
      return { error: 'offline' };
    }
  }, initialState);

  // Editing a page means holding it. The lease is taken when this form mounts
  // and returned when it goes away, so two people cannot both be told they are
  // editing the same page.
  //
  // A page the visual editor can keep byte for byte is edited in a live session
  // instead: the session holds one lease for everybody in it, so several people
  // can be in the page at once and still contend with agents as one writer. The
  // exclusive lease remains for the pages that cannot — they are edited as
  // Markdown, by one person, as before.
  const live = useLiveSession(mode === 'edit' ? initial.pageId : undefined, initial.body);
  const solo = mode === 'edit' && live.mode === 'solo';
  const shared = mode === 'edit' && live.mode === 'session';
  const lease = useEditLease(solo ? initial.pageId : undefined);
  const snapshot = live.snapshot;
  const sessionReady =
    shared &&
    snapshot !== null &&
    snapshot.ready &&
    live.provider !== null &&
    live.parsed !== null &&
    live.applyMarkdown !== null &&
    live.markdown !== null;
  const sessionLive = sessionReady && snapshot.status === 'live';
  const blocked = solo
    ? lease.status === 'conflict' || lease.status === 'lost'
    : mode === 'edit' && !sessionLive;
  const bodySession: BodySession | undefined =
    sessionReady && live.provider && live.parsed && live.applyMarkdown && live.markdown
      ? {
          provider: live.provider,
          parsed: live.parsed,
          editable: sessionLive,
          alone: live.alone,
          applyMarkdown: live.applyMarkdown,
          markdown: live.markdown,
        }
      : undefined;
  const others = (snapshot?.participants ?? []).filter(
    (entry) => entry.client_id !== live.provider?.clientId,
  );

  const [body, setBody] = useState(initial.body);
  const [title, setTitle] = useState(initial.title);
  const [parentId, setParentId] = useState(initial.parentId);
  const [segment, setSegment] = useState(initial.segment);
  // An edit with the segment cleared keeps the page's current segment, which is
  // what the server does too; a new page falls back to its title.
  const generatedSegment = title.trim() === '' ? '' : generateSegment(title);
  const resultingPath = previewPath(
    parents,
    parentId,
    segment,
    mode === 'edit' ? initial.segment : generatedSegment,
  );
  // Fixed when the form opens: a title that changed size while being typed would jump.
  const [titleClass] = useState(() => titleSize(initial.title || 'x'.repeat(24)));
  const bodyEditor = useRef<BodyEditorHandle | null>(null);
  const [kind, setKind] = useState(initial.kind);
  const kindChosen = useRef(false);
  const [note, setNote] = useState('');
  const wide = useSyncExternalStore(watchWide, isWide, () => true);
  const saveButton = useRef<HTMLButtonElement>(null);
  const problems = useRef<HTMLDivElement>(null);
  const [summary, setSummary] = useState(initial.summary);
  const summaryChanged = summary !== initial.summary;
  // The title as last saved by anybody. A session is told when somebody renames
  // the page, and a title this person has not touched follows.
  const [savedTitle, setSavedTitle] = useState(initial.title);
  const sessionTitle = snapshot?.base?.title;
  if (sessionTitle !== undefined && sessionTitle !== savedTitle) {
    setSavedTitle(sessionTitle);
    if (title === savedTitle) setTitle(sessionTitle);
  }
  const formRef = useRef<HTMLFormElement>(null);
  const vectorRef = useRef<HTMLInputElement>(null);
  const lastEditAt = useRef(0);

  // Text typed into a session is saved for its author after a minute of quiet,
  // so that closing the tab costs a minute of work at most. Everybody's browser
  // would do it at the same moment, so only the first in the list does; a save
  // that changes nothing writes nothing, should two of them do it anyway.
  useEffect(() => {
    const provider = live.provider;
    if (!sessionLive || !provider) return;
    const timer = setInterval(() => {
      const state = provider.state;
      const first = [...state.participants].sort((a, b) => a.client_id.localeCompare(b.client_id))[0];
      if (!state.unsaved || first?.client_id !== provider.clientId) return;
      if (Date.now() - lastEditAt.current < 60_000) return;
      const markdown = bodyEditor.current?.flush();
      if (markdown !== undefined) void provider.save(markdown, { autosave: true });
    }, 15_000);
    return () => clearInterval(timer);
  }, [sessionLive, live.provider]);

  const dirty =
    (shared ? (snapshot?.unsaved ?? false) : body !== initial.body) ||
    title !== savedTitle ||
    segment !== initial.segment ||
    parentId !== initial.parentId ||
    kind !== initial.kind ||
    summaryChanged;
  // What was typed in a session outlives the tab; the fields around it do not.
  const onlyText = shared && title === savedTitle && segment === initial.segment && kind === initial.kind && !summaryChanged;
  const changed = [
    title !== savedTitle && 'title',
    segment !== initial.segment && 'segment',
    parentId !== initial.parentId && 'parent',
    kind !== initial.kind && 'kind',
    summaryChanged && 'summary',
  ].filter(Boolean);
  const [leaving, setLeaving] = useState<string | null>(null);
  // Once a session is over, the server has its text and shows it when the page is loaded again.
  const handedOver = onlyText && parentId === initial.parentId && snapshot?.status === 'reset';
  useUnsavedChangesGuard(dirty && !pending && !handedOver, setLeaving);

  // A new page is kept in the browser as it is written, until it has been created.
  const written = useRef(false);
  const keepDraft = useEffectEvent(() => {
    if (!draft || pending || (!dirty && !written.current)) return;
    written.current = true;
    saveDraft(window.localStorage, draft.storageKey, {
      id: draft.id,
      savedAt: Date.now(),
      title,
      segment,
      parentId,
      kind,
      summary,
      body,
    });
  });
  useEffect(() => {
    const timer = setTimeout(keepDraft, 500);
    return () => clearTimeout(timer);
  }, [title, segment, parentId, kind, summary, body]);
  useEffect(() => {
    if (!draft) return;
    const leaving = () => {
      bodyEditor.current?.flush();
      keepDraft();
    };
    window.addEventListener('pagehide', leaving);
    return () => window.removeEventListener('pagehide', leaving);
    // The draft is named once, when the form opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ctrl/Cmd+S. In a session the text is saved and the editor stays open; with
  // anything else to save it is the same as pressing the button.
  const saveNow = useEffectEvent(() => {
    const button = saveButton.current;
    if (!button || button.disabled) return;
    const provider = live.provider;
    const markdown = onlyText && note === '' && sessionLive && provider ? bodyEditor.current?.flush() : undefined;
    if (markdown === undefined || !provider) {
      button.click();
      return;
    }
    // Refused: the button's way shows the reason.
    void provider.save(markdown).then((response) => {
      if (!response?.ok) button.click();
    });
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || event.code !== 'KeyS') return;
      event.preventDefault();
      if (!event.repeat && !document.querySelector('dialog[open]')) saveNow();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  // The save button stays on screen while its answer may be far above.
  useEffect(() => {
    if (state.error) problems.current?.scrollIntoView({ block: 'center' });
  }, [state]);

  const savedMeanwhile =
    shared && initial.version !== undefined && snapshot?.base != null && snapshot.base.contentHash !== initial.baseContentHash;
  const paused = shared && (snapshot?.status === 'paused' || snapshot?.status === 'reset');
  const offline = shared && snapshot?.status === 'offline';
  const status = pending
    ? tc('loading')
    : offline
      ? t('statusOffline')
      : paused
        ? t('statusPaused')
        : dirty
          ? t('statusUnsaved')
          : savedMeanwhile && snapshot?.lastSavedBy
            ? t('sessionSavedBy', { name: snapshot.lastSavedBy })
            : mode === 'edit'
              ? t('statusClean')
              : t('newTitle');
  const withWhom = format.list(others.map((entry) => entry.name));
  const leaveText = draft
    ? t('leaveDraft')
    : !shared
      ? t('leaveLost')
      : !onlyText
        ? t('leaveFields')
        : others.length > 0
          ? t('leaveWith', { names: withWhom, count: others.length })
          : t('leaveAlone');
  const noteInput = (
    <Input
      id="note"
      name="note"
      value={note}
      onChange={(event) => setNote(event.target.value)}
      maxLength={300}
      autoComplete="off"
      aria-label={wide ? t('changeNote') : undefined}
      placeholder={wide ? t('changeNote') : undefined}
      title={t('changeNoteHint')}
      className={wide ? 'min-h-10 w-70 min-w-0 shrink text-sm' : undefined}
    />
  );
  const kindField = (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold">{t('kind')}</legend>
      <div className="options">
        {(['human', 'technical'] as const).map((value) => (
          <label key={value} className="option">
            <input
              type="radio"
              name="kind"
              value={value}
              checked={kind === value}
              onChange={() => {
                kindChosen.current = true;
                setKind(value);
              }}
            />
            <span className="option-name">{t(value === 'human' ? 'kindHuman' : 'kindTechnical')}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
  const above = parents.find((parent) => parent.id === parentId);
  // The way to the page: every page its address goes through.
  const crumbs = [
    { label: spaceName, href: spaceHref(spaceKey) },
    ...(above ? parents.filter((parent) => parent.id === above.id || above.path.startsWith(`${parent.path}/`)) : []).map((parent) => ({
      label: parent.title,
      href: spacePageHref(spaceKey, parent.id),
    })),
  ];

  return (
    <div>
      <LeaveDialog
        href={leaving}
        text={leaveText}
        keeps={Boolean(draft) || (shared && onlyText)}
        saveLabel={mode === 'create' ? t('create') : undefined}
        onSave={blocked ? undefined : () => saveButton.current?.click()}
        onStay={() => setLeaving(null)}
      />
      <form
        ref={formRef}
        action={formAction}
        className="grid grid-cols-1 gap-6 [--editor-bar:3.875rem] max-sm:gap-5"
      >
        {mode === 'create' ? <input type="hidden" name="spaceKey" value={spaceKey} /> : null}
        {initial.pageId ? <input type="hidden" name="pageId" value={initial.pageId} /> : null}
        {initial.baseContentHash ? (
          <input type="hidden" name="baseContentHash" value={initial.baseContentHash} />
        ) : null}
        {/* Carries the lease into the save. Empty when the browser could not
            take one, in which case the action takes one of its own. */}
        {solo ? <input type="hidden" name="claimId" value={lease.claimId ?? ''} /> : null}
        {mode === 'edit' ? <input type="hidden" name="changed" value={changed.join(' ')} /> : null}
        {/* A save from inside a session names the browser's connection to it and
            the document the body was read from; both are filled in as it is sent. */}
        {shared ? <input type="hidden" name="collabClient" value={live.provider?.clientId ?? ''} /> : null}
        {shared ? <input ref={vectorRef} type="hidden" name="collabStateVector" defaultValue="" /> : null}

        <div className="editor-bar sticky top-0 z-30 -mt-7 -mr-10 -ml-14 flex min-h-15.5 items-center gap-x-4 gap-y-2 border-b-2 border-foreground bg-background py-2 pr-10 pl-14 text-sm max-sm:-mx-5 max-sm:-mt-4 max-sm:flex-wrap max-sm:px-5">
          <p role="status" className="flex min-w-0 shrink-0 max-sm:shrink items-center gap-2">
            {dirty || offline || paused ? <span aria-hidden className="size-2 shrink-0 rounded-full bg-foreground" /> : null}
            <span className="truncate" title={status}>
              {status}
            </span>
          </p>
          {others.length > 0 ? (
            <div className="flex min-w-0 items-center gap-2 text-muted-foreground" title={withWhom}>
              {others.slice(0, 3).map((entry) => (
                // The ring is the colour of this person's cursor in the text.
                <span key={entry.client_id} className="rounded-full" style={{ boxShadow: `0 0 0 2px ${entry.colour}` }}>
                  <Mark type="user" name={entry.name} />
                </span>
              ))}
              <span className="truncate max-xl:sr-only">
                {t(paused ? 'sessionWaiting' : 'sessionWith', { names: withWhom, count: others.length })}
              </span>
            </div>
          ) : null}
          <div className="ml-auto flex min-w-0 items-center gap-2 max-sm:w-full max-sm:*:flex-1">
            {wide && mode === 'edit' ? noteInput : null}
            <Link href={cancelHref} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              {t('close')}
            </Link>
            <Button
              ref={saveButton}
              type="submit"
              size="sm"
              title={t('saveShortcut')}
              disabled={pending || blocked}
              onClick={(event) => {
                // The visual editor reports changes after a short pause; the
                // save must carry what is on screen, so it is read out now.
                flushSync(() => {
                  bodyEditor.current?.flush();
                });
                const provider = live.provider;
                if (!shared || !provider) return;
                // In a session the server has to have every edit the body was
                // read from before it is told the body is saved, and sending them
                // takes a moment: the form is submitted once they have gone.
                event.preventDefault();
                void provider.drain().then((sent) => {
                  // The form says there is no connection; nothing is lost by waiting.
                  if (!sent) return;
                  if (vectorRef.current) vectorRef.current.value = provider.stateVector();
                  formRef.current?.requestSubmit();
                });
              }}
            >
              {pending ? tc('loading') : mode === 'create' ? t('createShort') : t('saveShort')}
            </Button>
          </div>
        </div>

        <div className="grid gap-4">
          <Breadcrumbs label={ts('breadcrumbLabel')} items={crumbs} />
          <TitleField
            value={title}
            size={titleClass}
            label={t('title')}
            // A new page starts with its name; an edit starts wherever the reader was.
            autoFocus={mode === 'create'}
            onChange={setTitle}
          />
        </div>

        <div ref={problems} className="grid gap-3 empty:hidden">
          {notice}
          {state.error === 'forbidden' ? <Alert tone="error">{t('errorForbidden')}</Alert> : null}
          {state.error === 'conflict' ? (
            <Alert tone="error">{state.message ?? t('errorConflict')}</Alert>
          ) : null}
          {state.error === 'offline' ? <Alert tone="error">{t('errorOffline')}</Alert> : null}
          {state.error === 'stale_base' ? <Alert tone="error">{t('errorStaleBase')}</Alert> : null}
          {state.error === 'validation' && !state.blockIssues ? (
            <Alert tone="error">{state.message ?? t('errorValidation')}</Alert>
          ) : null}
          {state.error === 'validation' && state.blockIssues ? (
            <Alert tone="error">{t('errorBlocks')}</Alert>
          ) : null}
          {state.error === 'not_found' ? <Alert tone="error">{t('errorNotFound')}</Alert> : null}
          {state.error === 'claim_lost' && lease.status !== 'lost' ? <Alert tone="error">{t(solo ? 'claimLostSolo' : 'claimLost')}</Alert> : null}
          {state.error === 'generic' ? <Alert tone="error">{t('errorGeneric')}</Alert> : null}
          {solo && lease.status === 'acquiring' ? (
            <Alert>{t('claimAcquiring')}</Alert>
          ) : null}
          {solo && lease.status === 'conflict' ? (
            <Alert tone="error">
              {t('claimHeldByOther', {
                name: lease.heldBy ?? t('claimSomeoneElse'),
                since: formatDateTime(format, lease.heldSince) ?? '—',
              })}{' '}
              <Link href={cancelHref} className="tlink">
                {t('claimReadOnly')}
              </Link>
            </Alert>
          ) : null}
          {solo && lease.status === 'lost' ? (
            <Alert tone="error">{t('claimLostSolo')}</Alert>
          ) : null}
          {solo && lease.status === 'error' ? (
            <Alert tone="error">{t('claimError')}</Alert>
          ) : null}
          {mode === 'edit' && (live.mode === 'checking' || (shared && !sessionReady && snapshot?.status !== 'reset')) ? (
            <Alert>{t('sessionJoining')}</Alert>
          ) : null}
          {sessionReady && snapshot.status === 'paused' ? (
            <Alert tone={snapshot.heldBy ? 'error' : 'info'}>
              <span className="flex flex-wrap items-center gap-3">
                <span>
                  {snapshot.heldBy ? t('sessionPausedHeld', { name: snapshot.heldBy }) : t('sessionPausedIdle')}
                </span>
                <Button type="button" size="sm" variant="outline" onClick={() => void live.provider?.resume()}>
                  {t('sessionResume')}
                </Button>
              </span>
            </Alert>
          ) : null}
          {shared && snapshot?.status === 'paused' && !snapshot.ready ? (
            <Alert tone="error">
              {snapshot.heldBy ? t('sessionPausedHeld', { name: snapshot.heldBy }) : t('sessionPausedIdle')}{' '}
              <Link href={cancelHref} className="tlink">
                {t('claimReadOnly')}
              </Link>
            </Alert>
          ) : null}
          {shared && snapshot?.status === 'offline' ? <Alert tone="error">{t('sessionOffline')}</Alert> : null}
          {shared && snapshot?.status === 'reset' ? (
            <Alert tone="error">
              {t('sessionReset')}{' '}
              <a href="" className="tlink">
                {t('sessionReload')}
              </a>
            </Alert>
          ) : null}
          {savedMeanwhile && initial.pageId && initial.version !== undefined ? (
            <Alert>
              {t('sessionSavedMeanwhile')}{' '}
              <Link href={spacePageVersionHref(spaceKey, initial.pageId, initial.version)} className="tlink">
                {t('sessionBefore')}
              </Link>
            </Alert>
          ) : null}
        </div>

        {mode === 'create' ? (
          <div className="grid items-start gap-x-8 gap-y-5 xl:grid-cols-2">
            <Field label={t('where')} htmlFor="parentId">
              <Select
                id="parentId"
                name="parentId"
                value={parentId}
                onChange={(event) => {
                  const next = event.target.value;
                  setParentId(next);
                  // A page is usually written for the same readers as the one above it.
                  const above = parents.find((parent) => parent.id === next);
                  if (above && !kindChosen.current) setKind(above.kind);
                }}
              >
                <option value="">{t('parentNone')}</option>
                {parents.map((parent) => (
                  <option key={parent.id} value={parent.id}>
                    {/* Indented by depth, so the picker reads as the tree it is. */}
                    {`${'\u00a0\u00a0'.repeat(parent.depth)}${parent.title} (${lastSegment(parent.path)})`}
                  </option>
                ))}
              </Select>
            </Field>
            {kindField}
          </div>
        ) : (
          <input type="hidden" name="parentId" value={initial.parentId} />
        )}

        <div className="grid gap-2">
          {mode === 'edit' && !solo && !bodySession ? (
            // Nothing to type into until the session says what the page is: an
            // editor opened on the form's copy would be editing a different
            // document from everybody else's.
            <p className="border-y border-border py-4 text-muted-foreground">
              {t('loadingEditor')}
            </p>
          ) : (
            <BodyEditor
              name="body"
              initialBody={bodySession && snapshot?.base ? snapshot.base.body : initial.body}
              serverIssues={state.blockIssues ?? []}
              onBodyChange={(next) => {
                lastEditAt.current = Date.now();
                setBody(next);
              }}
              handleRef={bodyEditor}
              renderPreview={renderPreviewAction}
              session={bodySession}
              imageUploadEndpoint={
                initial.pageId
                  ? `/api/v1/pages/${initial.pageId}/images`
                  : `/api/v1/spaces/${encodeURIComponent(spaceKey)}/images`
              }
            />
          )}
        </div>

        {shared ? <p className="text-sm text-muted-foreground">{t('sessionAutosave')}</p> : null}
        {wide || mode === 'create' ? null : (
          <Field label={t('changeNotePlaceholder')} htmlFor="note" hint={t('changeNoteBelow')}>
            {noteInput}
          </Field>
        )}

        <details className="border-t border-foreground pt-4" open={resultingPath === 'invalid' || undefined}>
          <summary className="cursor-pointer">
            <span className="font-semibold">{t('properties')}</span>{' '}
            <span className="text-muted-foreground">
              {t(kind === 'human' ? 'propertiesHuman' : 'propertiesTechnical')}
              {above ? `, ${t('propertiesUnder', { title: above.title })}` : null}
            </span>
          </summary>
          <div className="mt-5 grid gap-5">
            {mode === 'edit' && initial.pageId ? (
              <div className="grid gap-5">
                {kindField}
                <p>
                  {t('where')}: {parents.find((parent) => parent.id === initial.parentId)?.title ?? t('parentNone')}.{' '}
                  <Link href={spacePageMoveHref(spaceKey, initial.pageId)} className="tlink">
                    {t('moveElsewhere')}
                  </Link>
                </p>
              </div>
            ) : null}
            <Field label={t('summary')} htmlFor="summary" hint={t('summaryHint')}>
              <Input id="summary" name="summary" value={summary} onChange={(event) => setSummary(event.target.value)} maxLength={2000} />
            </Field>
            <div className="grid gap-1.5">
              <Field label={t('segment')} htmlFor="segment" hint={t('segmentHint')}>
                <Input
                  id="segment"
                  name="segment"
                  value={segment}
                  onChange={(event) => setSegment(event.target.value)}
                  maxLength={80}
                  placeholder={generatedSegment || 'auth'}
                  className="font-mono"
                />
              </Field>
              <p className="text-sm text-muted-foreground" aria-live="polite">
                {resultingPath === 'invalid'
                  ? t('resultingPathUnknown')
                  : resultingPath === null
                    ? null
                    : t.rich('resultingPath', {
                        space: spaceKey,
                        path: resultingPath,
                        code: (chunks) => <code className="font-mono text-foreground">{chunks}</code>,
                      })}
              </p>
            </div>
          </div>
        </details>
      </form>
    </div>
  );
}

/** The title as large as the page will show it, growing with its lines. Enter goes on to the text. */
function TitleField({
  value,
  size,
  label,
  autoFocus,
  onChange,
}: {
  value: string;
  size: string;
  label: string;
  autoFocus: boolean;
  onChange: (value: string) => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    // The browser's own autofocus would scroll the way to the page out of sight.
    if (autoFocus) field.current?.focus({ preventScroll: true });
  }, [autoFocus]);
  useEffect(() => {
    const element = field.current;
    if (!element) return;
    const fit = () => {
      element.style.height = 'auto';
      element.style.height = `${element.scrollHeight}px`;
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [value]);
  return (
    <textarea
      ref={field}
      id="title"
      name="title"
      rows={1}
      value={value}
      required
      maxLength={300}
      aria-label={label}
      placeholder={label}
      onChange={(event) => onChange(event.target.value.replace(/\s*\n\s*/g, ' '))}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        document.querySelector<HTMLElement>('.visual-editor-body')?.focus();
      }}
      className={`${size} block w-full resize-none overflow-hidden bg-transparent pb-1`}
    />
  );
}
