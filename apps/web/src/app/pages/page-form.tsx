'use client';

import Link from 'next/link';
import { unstable_rethrow, useRouter } from 'next/navigation';
import { startTransition, useActionState, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import type { BlockIssue } from '@clewwiki/content/blocks';

import { createPageAction, renderPreviewAction, updatePageAction } from './actions';
import type { PageFormState } from './actions';
import { PlaceLine } from './place-line';
import { TakesBackContext } from './return-text';
import type { TakesBack } from './return-text';
import { deleteUnsavedTextAction } from './unsaved-actions';
import { useEditLease } from './use-edit-lease';
import { titleSize } from '@/components/page-head';
import { Mark } from '@/components/who';
import { Icon } from '@/components/icons';
import { Button, buttonVariants } from '@/components/ui/button';
import { Alert } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/field';
import { BodyEditor } from '@/components/editor/body-editor';
import type { BodyEditorHandle, BodySession } from '@/components/editor/body-editor';
import { CompareView } from '@/components/editor/compare-view';
import type { DraftField } from '@/components/editor/collab/initial-state';
import type { SavedFields } from '@/components/editor/collab/provider';
import { useLiveSession } from '@/components/editor/collab/use-session';
import type { DraftFields } from '@/components/editor/collab/use-session';
import { EditorDialog } from '@/components/editor/editor-dialog';
import { LeaveDialog } from '@/components/editor/leave-dialog';
import { MenuLine, MenuRow } from '@/components/editor/menu-row';
import { NoticesProvider, useNotices } from '@/components/editor/notices';
import { useNarrow, useWide } from '@/components/editor/use-narrow';
import { useUnsavedChangesGuard } from '@/components/editor/use-unsaved-changes';
import { dropDraft, saveDraft } from '@/lib/pages/drafts';
import { randomId } from '@/lib/random-id';
import { slugifySegment } from '@/lib/pages/paths';
import { generateSegment } from '@/lib/pages/slug';
import { spacePageHref, spacePageMoveHref } from '@/lib/spaces/urls';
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
  draft?: { id: string; storageKey: string; savedAt?: number };
}

const initialState: PageFormState = {};

/** The page as it was last published, by anybody. */
interface Published extends Record<DraftField, string> {
  body: string;
  version: number;
  contentHash: string;
}

type FieldValues = Partial<Record<DraftField, string>>;

/** A text that is not in the page's draft any more, and has yet to be put back or dropped. */
interface Mine {
  markdown: string;
  /** The title and the properties that were changed in it. */
  fields: FieldValues;
  base: string;
  textId: string | null;
  /** Opened by hand, over a text that is all right as it is: there is a way back. */
  asked?: boolean;
}

/** One to be put back over a page that says `over`; over anything else, the two are compared. */
interface Return extends Mine {
  over: string;
}

const NO_FIELDS: DraftFields = {};
const noFields = { subscribe: () => () => undefined, getSnapshot: () => NO_FIELDS };

/**
 * The path a page will get, as the server will build it: the parent's path, then
 * the typed segment or, failing that, the fallback. On create the fallback is
 * the segment generated from the title; on edit it is the page's current
 * segment. `invalid` when a typed segment has nothing a segment can be made of,
 * `null` when there is nothing to show yet. A taken generated path is numbered
 * by the server, which the preview does not try to predict.
 */
function previewPath(parents: PageFormParent[], parentId: string, segment: string, fallback: string): string | 'invalid' | null {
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

/** What a refused save means for the form, from the answer of the API. */
function problemOf(status: number, answer: unknown): PageFormState {
  const error = (answer as { error?: { code?: string; message?: string; details?: Record<string, unknown> } } | null)?.error;
  if (!error || status >= 500) return { error: 'generic' };
  const issues = error.details?.block_issues;
  return {
    error: error.details?.reason === 'paused' || error.details?.reason === 'claim_ended' ? 'claim_lost' : (error.code ?? 'generic'),
    message: error.message,
    ...(Array.isArray(issues) ? { blockIssues: issues as BlockIssue[] } : {}),
    ...(error.details?.reason === 'path_taken' || typeof error.details?.path === 'string' ? { taken: true } : {}),
  };
}

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name}.md`;
  link.click();
  URL.revokeObjectURL(url);
}

export function PageForm(props: PageFormProps) {
  return (
    <NoticesProvider>
      <PageEditor {...props} />
    </NoticesProvider>
  );
}

/**
 * The page editor.
 *
 * The body is edited visually or as Markdown, and stored as Markdown either
 * way: the stored form is what agents read and what exports carry, so the
 * visual editor is a view onto it rather than a second format. A page opened
 * and saved without edits is handed back byte for byte.
 *
 * Nothing written here is seen by readers until somebody publishes it. Until
 * then a page that exists has a draft on the server, shared by whoever edits
 * it, and a new page has one in this browser.
 */
function PageEditor({ mode, spaceKey, spaceName, parents, initial, cancelHref, notice, draft }: PageFormProps) {
  const t = useTranslations('editor');
  const tc = useTranslations('common');
  const format = useFormatter();
  const router = useRouter();
  const notices = useNotices();
  const narrow = useNarrow();
  const wide = useWide();

  const action = mode === 'create' ? createPageAction : updatePageAction;
  const draftRef = useRef(draft);
  /** The id a new page is to have: the same however many times this form is sent. */
  const newId = useRef<string | null>(null);
  const created = useRef(false);
  const [state, formAction, submitting] = useActionState(async (previous: PageFormState, data: FormData): Promise<PageFormState> => {
    if (mode === 'create') data.set('newId', (newId.current ??= randomId()));
    try {
      return await action(previous, data);
    } catch (error) {
      // Being sent on to the page is how a new one says it was created. Only then
      // is the copy in the browser no longer needed.
      const kept = draftRef.current;
      if (kept && String((error as { digest?: unknown } | null)?.digest).startsWith('NEXT_REDIRECT')) {
        created.current = true;
        dropDraft(window.localStorage, kept.storageKey, kept.id);
      }
      unstable_rethrow(error);
      // Everything else is a request that did not get through. The form stays,
      // with all that is in it, instead of giving way to an error page.
      console.error('[pages] the form was not sent', error);
      return { error: 'offline' };
    }
  }, initialState);

  // Editing a page means holding it. A page the visual editor can keep byte for
  // byte is edited in a live session, which holds one lease for everybody in it,
  // so several people can be in the page at once and still contend with agents
  // as one writer. The exclusive lease remains for the pages that cannot: they
  // are edited as Markdown, by one person.
  const live = useLiveSession(mode === 'edit' ? initial.pageId : undefined, initial.body);
  const solo = mode === 'edit' && live.mode === 'solo';
  const shared = mode === 'edit' && !solo;
  const lease = useEditLease(solo ? initial.pageId : undefined);
  const { snapshot, provider } = live;
  const ready = live.mode === 'session' && snapshot !== null && snapshot.ready && provider !== null && live.parsed !== null;
  const status = shared ? (snapshot?.status ?? 'connecting') : 'live';
  // Written without a connection, the text waits in this tab and goes when there is one.
  const writable = shared ? ready && (status === 'live' || status === 'offline') : lease.status !== 'conflict' && lease.status !== 'lost';
  const others = (snapshot?.participants ?? []).filter((entry) => entry.client_id !== provider?.clientId);
  const session: BodySession | undefined =
    ready && live.parsed && live.applyMarkdown && live.markdown
      ? { provider, parsed: live.parsed, editable: writable, alone: live.alone, applyMarkdown: live.applyMarkdown, markdown: live.markdown }
      : undefined;

  const [published, setPublished] = useState<Published>({
    title: initial.title,
    segment: initial.segment,
    parentId: initial.parentId,
    kind: initial.kind,
    summary: initial.summary,
    body: initial.body,
    version: initial.version ?? 0,
    contentHash: initial.baseContentHash ?? '',
  });
  const base = snapshot?.base;
  if (base && (base.contentHash !== published.contentHash || base.version !== published.version)) setPublished(base);

  // The title and the properties: in a session they are part of the shared
  // draft, elsewhere they are this form's.
  const [own, setOwn] = useState<FieldValues>({});
  const store = (shared && live.fields) || noFields;
  const typed = useSyncExternalStore(store.subscribe, store.getSnapshot, () => NO_FIELDS);
  const changedTo = (name: DraftField): string | undefined => {
    const entry = typed[name];
    const value = shared ? (entry?.was === published[name] ? entry.value : undefined) : own[name];
    return value === published[name] ? undefined : value;
  };
  const valueOf = (name: DraftField): string => changedTo(name) ?? published[name];
  const write = (name: DraftField, value: string) => {
    if (!shared) setOwn((before) => ({ ...before, [name]: value }));
    else live.fields?.write(name, { value, was: published[name] });
  };
  const title = valueOf('title');
  const segment = valueOf('segment');
  const parentId = valueOf('parentId');
  const kind = valueOf('kind') as 'technical' | 'human';
  const summary = valueOf('summary');
  const changed = (['title', 'segment', 'parentId', 'kind', 'summary'] as const).filter((name) => changedTo(name) !== undefined);

  /** The changed fields of the draft, by themselves: what has been published since is not among them. */
  const changedFields = (): FieldValues => Object.fromEntries(changed.map((name) => [name, valueOf(name)]));

  const [body, setBody] = useState(initial.body);
  // An edit with the segment cleared keeps the page's current segment, which is
  // what the server does too; a new page falls back to its title.
  const generatedSegment = title.trim() === '' ? '' : generateSegment(title);
  const resultingPath = previewPath(parents, parentId, segment, mode === 'edit' ? published.segment : generatedSegment);
  // Fixed when the form opens: a title that changed size while being typed would jump.
  const [titleClass] = useState(() => titleSize(initial.title || 'x'.repeat(24)));
  const bodyEditor = useRef<BodyEditorHandle | null>(null);
  const kindChosen = useRef(false);
  const [note, setNote] = useState('');
  const [uploading, setUploading] = useState(0);
  /** Typed as Markdown a moment ago, and not in the draft yet. */
  const [unshared, setUnshared] = useState(false);
  const titleField = useRef<HTMLTextAreaElement>(null);
  const problems = useRef<HTMLDivElement>(null);
  const [toolsSlot, setToolsSlot] = useState<HTMLElement | null>(null);
  const [moreSlot, setMoreSlot] = useState<HTMLElement | null>(null);
  const [asking, setAsking] = useState<'upload' | 'together' | 'note' | null>(null);
  const [leaving, setLeaving] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [answer, setAnswer] = useState<PageFormState>(initialState);
  const [mine, setMine] = useState<Mine | null>(null);
  const [savedAt, setSavedAt] = useState<number | 'noRoom' | null>(draft?.savedAt ?? null);
  const [untitled, setUntitled] = useState(false);

  const dirty = (shared ? (snapshot?.unsaved ?? false) || unshared : body !== published.body) || changed.length > 0;
  const pending = submitting || sending;
  const problem = shared ? answer : state;
  const comparing = mine !== null && ready;
  // The server has the text of a session; a new page is in this browser.
  const kept = shared ? ((snapshot?.sent ?? true) && !unshared) || snapshot?.status === 'reset' : draft !== undefined && savedAt !== 'noRoom';
  useUnsavedChangesGuard(dirty && !pending, setLeaving, kept);

  /* ------------------------------ a new page ------------------------------ */

  // It is kept in the browser as it is written, until it has been created.
  const written = useRef(false);
  const keepDraft = useEffectEvent((text: string = body) => {
    if (!draft || pending || created.current || (!dirty && text === published.body && !written.current)) return;
    written.current = true;
    const saved = saveDraft(window.localStorage, draft.storageKey, { id: draft.id, savedAt: Date.now(), title, segment, parentId, kind, summary, body: text });
    setSavedAt(saved ? Date.now() : 'noRoom');
  });
  useEffect(() => {
    const timer = setTimeout(() => keepDraft(), 500);
    return () => clearTimeout(timer);
  }, [title, segment, parentId, kind, summary, body]);
  useEffect(() => {
    if (!draft) return;
    // What the editor has now, which this form may not have been told yet.
    const gone = () => keepDraft(bodyEditor.current?.flush());
    window.addEventListener('pagehide', gone);
    return () => {
      window.removeEventListener('pagehide', gone);
      gone();
    };
    // The draft is named once, when the form opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ------------------------------ publishing ------------------------------ */

  const saveText = { label: t('downloadText'), run: () => download(segment || 'page', bodyEditor.current?.flush() ?? body) };

  /** Publishes the draft with this text; `chosen` are fields put into it just now. */
  const send = async (markdown: string, then?: string, chosen: FieldValues = {}): Promise<boolean> => {
    if (!provider || pending) return false;
    setSending(true);
    const typedNote = note.trim();
    const next: FieldValues = { ...changedFields(), ...chosen };
    const fields: SavedFields = {
      ...(next.title?.trim() ? { title: next.title.trim() } : {}),
      ...(next.summary === undefined ? {} : { summary: next.summary.trim() || null }),
      ...(next.segment?.trim() ? { segment: next.segment.trim() } : {}),
      ...(next.parentId === undefined ? {} : { parent_id: next.parentId || null }),
      ...(next.kind === undefined ? {} : { page_kind: next.kind as 'technical' | 'human' }),
      ...(typedNote === '' ? {} : { note: typedNote }),
    };
    const response = await provider.save(markdown, fields);
    const said: unknown = await response?.json().catch(() => null);
    setSending(false);
    if (!response?.ok) {
      const refused = response ? problemOf(response.status, said) : { error: 'offline' };
      // Another text on the page ends the session, and the two are compared: `onEnded`.
      setAnswer(refused);
      if (!response) notices.show({ id: 'publish', bad: true, stays: true, text: t('noticeKeptHere'), actions: [saveText] });
      return false;
    }
    setAnswer(initialState);
    setNote('');
    if (then !== undefined) {
      router.push(then);
      return true;
    }
    const { version } = said as { version: number };
    notices.show({ id: 'publish', text: t('noticePublished', { version }), actions: [{ label: t('noticeOpen'), run: () => router.push(cancelHref) }] });
    // The tree beside the page shows its title.
    router.refresh();
    // There is nothing to publish now, and a button that is off cannot keep the focus.
    if (!narrow) setTimeout(() => (document.activeElement === document.body ? bodyEditor.current?.focus() : undefined));
    return true;
  };

  /** A new page, or one edited alone: sent by hand, as the page around it has forms of its own. */
  const submit = (markdown: string) => {
    const data = new FormData();
    if (mode === 'create') data.set('spaceKey', spaceKey);
    else {
      data.set('pageId', initial.pageId ?? '');
      data.set('baseContentHash', published.contentHash);
      // Empty when the browser could not take a lease; the action takes one of its own then.
      data.set('claimId', lease.claimId ?? '');
      data.set('changed', changed.map((name) => (name === 'parentId' ? 'parent' : name)).join(' '));
    }
    for (const name of ['title', 'segment', 'parentId', 'kind', 'summary'] as const) data.set(name, valueOf(name));
    data.set('note', note);
    // As JSON: a form would turn the page's line endings into its own.
    data.set('body', JSON.stringify(markdown));
    data.set('bodyEncoding', 'json');
    startTransition(() => formAction(data));
  };

  /** Where to go once it is published, when somebody was on the way out. */
  const after = useRef<string | undefined>(undefined);
  const publish = (sure = false) => {
    if (pending || !writable) return;
    if (title.trim() === '') {
      setUntitled(true);
      titleField.current?.focus();
      return;
    }
    if (!sure && uploading > 0) return setAsking('upload');
    if (!sure && others.length > 0) return setAsking('together');
    // The visual editor reports changes after a short pause; what is published
    // must be what is on screen, so it is read out now.
    const markdown = bodyEditor.current?.flush() ?? body;
    if (shared) void send(markdown, after.current);
    else submit(markdown);
    after.current = undefined;
  };

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || event.code !== 'KeyS') return;
    event.preventDefault();
    if (!event.repeat && !comparing && !document.querySelector('dialog[open]') && (dirty || mode === 'create')) publish();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey(event);
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, []);

  // The button stays on screen while its answer may be far above.
  useEffect(() => {
    if (problem.error) problems.current?.scrollIntoView({ block: 'center' });
  }, [problem]);

  /* ------------------------------ the draft ------------------------------- */

  /** Text to put back into the page as soon as it can be written in again. */
  const [returning, setReturning] = useState<Return | null>(null);
  const putBack = (fields: FieldValues) => {
    for (const [name, value] of Object.entries(fields)) write(name as DraftField, value);
  };
  const bringBack = ({ over, ...back }: Return) => {
    setReturning(null);
    if (live.markdown && live.markdown.getSnapshot() !== over) {
      // Somebody has written there since: theirs is not to be replaced unseen.
      setMine(back);
      return;
    }
    bodyEditor.current?.replace(back.markdown);
    putBack(back.fields);
    if (back.textId && initial.pageId) void forget(initial.pageId, back.textId);
  };
  const discard = async (then?: string) => {
    if (!provider) return;
    const markdown = bodyEditor.current?.flush() ?? body;
    const fields = changedFields();
    const dropped = await provider.discard();
    if (!dropped) {
      notices.show({ id: 'draft', bad: true, text: t('noticeNotDiscarded') });
      return;
    }
    // Whoever was on the way out goes; the draft waits above the editor.
    if (then !== undefined) {
      router.push(then);
      return;
    }
    notices.show({
      id: 'draft',
      stays: true,
      text: t('noticeDiscarded'),
      actions: [
        {
          label: t('draftReturn'),
          run: () => setReturning({ markdown, fields, base: published.body, textId: dropped.textId, over: published.body }),
        },
      ],
    });
  };

  /** For a text that was set aside earlier: it goes back over the page it was typed on, and beside any other. */
  const takesBack: TakesBack = {
    over: ready && writable ? (dirty ? (live.markdown?.getSnapshot() ?? published.body) : published.body) : null,
    take: (text) => {
      const back: Mine = { markdown: text.after, fields: text.fields, base: text.before, textId: text.id };
      if (!dirty && text.before === published.body) setReturning({ ...back, over: published.body });
      else setMine({ ...back, asked: true });
    },
  };

  // The session is over: its page has another text now, or its draft is gone.
  const ended = snapshot?.status === 'reset' ? snapshot.ended : null;
  const onEnded = useEffectEvent(() => {
    setAnswer(initialState);
    if (ended?.reason !== 'discarded' && dirty) {
      const markdown = live.markdown?.getSnapshot() ?? body;
      if (markdown !== published.body || changed.length > 0) setMine({ markdown, fields: changedFields(), base: published.body, textId: ended?.textId ?? null });
    }
    live.rejoin();
  });
  const over = shared && snapshot?.status === 'reset';
  useEffect(() => {
    if (!over) return;
    const timer = setTimeout(() => onEnded(), 0);
    return () => clearTimeout(timer);
  }, [over]);

  // Nobody typed for a while and the page went back to the agents: whoever
  // comes back to the text takes it again.
  const idle = shared && status === 'paused' && snapshot?.heldBy === null;
  const wake = useEffectEvent(() => void provider?.resume());
  useEffect(() => {
    if (!idle) return;
    const back = () => wake();
    document.addEventListener('pointerdown', back);
    document.addEventListener('keydown', back);
    return () => {
      document.removeEventListener('pointerdown', back);
      document.removeEventListener('keydown', back);
    };
  }, [idle]);

  const heldBy = shared && status === 'paused' ? (snapshot?.heldBy ?? null) : null;
  const offline = shared && status === 'offline';
  const refusedHere = shared && (snapshot?.refused ?? false);
  const tell = useEffectEvent(() => {
    if (heldBy !== null) {
      notices.show({ id: 'session', stays: true, text: t('noticeHeld', { name: heldBy }), actions: [{ label: t('noticeCheck'), run: () => void provider?.resume() }] });
    } else if (refusedHere) {
      notices.show({ id: 'session', bad: true, stays: true, text: t('noticeRefused'), actions: [saveText] });
    } else if (offline && dirty) {
      notices.show({ id: 'session', stays: true, text: t('noticeOffline'), actions: [saveText] });
    } else notices.drop('session');
  });
  useEffect(() => {
    // A connection that drops for a moment is not news.
    const timer = setTimeout(tell, offline ? 2_000 : 0);
    return () => clearTimeout(timer);
  }, [heldBy, offline, refusedHere, dirty]);

  /* ------------------------------- drawing -------------------------------- */

  const { version } = published;
  // Somebody else published the draft everybody here was writing.
  const byOther = snapshot?.lastSavedById && snapshot.participants.find((entry) => entry.client_id === provider?.clientId)?.user_id !== snapshot.lastSavedById ? snapshot.lastSavedBy : null;
  const tellPublished = useEffectEvent(() => {
    if (version > (initial.version ?? 0) && byOther) {
      notices.show({ id: 'publish', text: t('noticePublishedBy', { name: byOther, version }), actions: [{ label: t('noticeOpen'), run: () => router.push(cancelHref) }] });
    }
  });
  useEffect(() => tellPublished(), [version]);
  const says = ((): { long: string; short: string } => {
    if (pending) return { long: t('statusPublishing'), short: t('statusPublishing') };
    if (comparing) return { long: t('statusComparing', { version }), short: t('statusNewer', { version }) };
    if (shared && !snapshot) return { long: t('sessionJoining'), short: t('sessionJoining') };
    if (answer.error === 'offline' || state.error === 'offline') return { long: t(mode === 'create' ? 'statusNotCreated' : 'statusNotPublished'), short: t('statusOfflineShort') };
    if (offline) return { long: t(dirty ? 'statusOffline' : 'statusOfflineClean'), short: t('statusOfflineShort') };
    if (shared && status === 'paused') return { long: t(idle ? 'statusIdle' : 'statusPaused', { version }), short: t('statusPausedShort') };
    if (mode === 'create') {
      if (savedAt === 'noRoom') return { long: t('statusNoRoom'), short: t('statusNoRoomShort') };
      if (savedAt === null) return { long: t('statusNew'), short: t('statusNewShort') };
      return { long: t('statusBrowser', { time: format.dateTime(savedAt, { hour: 'numeric', minute: '2-digit' }) }), short: t('statusDraftShort') };
    }
    if (solo) return dirty ? { long: t('statusSolo'), short: t('statusSoloShort') } : { long: t('statusClean', { version }), short: t('statusCleanShort') };
    if (!ready) return { long: t('sessionJoining'), short: t('sessionJoining') };
    if (!dirty) return { long: t('statusClean', { version }), short: t('statusCleanShort') };
    if (!snapshot?.sent || unshared) return { long: t('statusSaving'), short: t('statusDraftShort') };
    return { long: t('statusDraft', { version }), short: t('statusDraftShort') };
  })();
  const withWhom = format.list(others.map((entry) => entry.name));
  const together = others.length > 0 ? t('sessionWith', { names: withWhom, count: others.length }) : null;
  const retry = problem.error === 'offline';
  const mainLabel = pending ? tc('loading') : retry ? t('retry') : mode === 'create' ? t(narrow ? 'createShort' : 'create') : t('publish');
  const above = parents.find((parent) => parent.id === parentId);
  const sameTitle = (value: string) => value.trim().toLocaleLowerCase();
  const namesake = mode === 'create' && title.trim() !== '' ? parents.find((parent) => sameTitle(parent.title) === sameTitle(title)) : undefined;
  const occupant = problem.taken ? parents.find((parent) => parent.path === resultingPath) : undefined;
  const leaveText = draft ? t('leaveDraft') : !shared ? t('leaveLost') : others.length > 0 ? t('leaveWith', { names: withWhom, count: others.length }) : t('leaveAlone', { version });

  const segmentField = (label: string, hint?: string) => (
    <Field label={label} htmlFor="segment" hint={hint}>
      <Input
        id="segment"
        value={segment}
        readOnly={!writable}
        onChange={(event) => write('segment', event.target.value)}
        maxLength={80}
        placeholder={generatedSegment || 'auth'}
        autoComplete="off"
        className="font-mono"
      />
    </Field>
  );
  const addressIn = problem.taken ? 'problem' : 'properties';
  const inform = (tone: 'error' | 'info', text: ReactNode) => <Alert tone={tone}>{text}</Alert>;
  const readOnlyLink = (
    <Link href={cancelHref} className="tlink">
      {t('claimReadOnly')}
    </Link>
  );

  return (
    <div className="page-editor">
      <LeaveDialog
        href={leaving}
        text={leaveText}
        keeps={draft !== undefined || shared}
        together={shared && others.length > 0}
        saveLabel={mode === 'create' ? t('create') : t('publish')}
        onSave={
          writable
            ? () => {
                after.current = leaving ?? undefined;
                publish();
              }
            : undefined
        }
        onDiscard={shared && writable && status === 'live' ? () => void discard(leaving ?? undefined) : undefined}
        onStay={() => setLeaving(null)}
      />
      {asking === 'upload' || asking === 'together' ? (
        <EditorDialog open onClose={() => setAsking(null)} title={asking === 'upload' ? t('publishUploadTitle', { count: uploading }) : t('publishTogetherTitle', { names: withWhom })}>
          <p>{t(asking === 'upload' ? 'publishUploadText' : 'publishTogetherText')}</p>
          <div className="flex flex-wrap gap-2 pt-5 pb-6 max-sm:grid">
            <Button
              onClick={() => {
                setAsking(null);
                publish(true);
              }}
            >
              {t(asking === 'upload' ? 'publishWithout' : 'publishAll')}
            </Button>
            <Button variant="outline" onClick={() => setAsking(null)}>
              {t('leaveStay')}
            </Button>
          </div>
        </EditorDialog>
      ) : null}
      {asking === 'note' ? (
        <EditorDialog
          open
          onClose={() => setAsking(null)}
          title={t('changeNoteTitle')}
          footer={
            <Button size="sm" onClick={() => setAsking(null)}>
              {t('changeNoteDone')}
            </Button>
          }
        >
          <Field label={t('changeNote')} htmlFor="note-dialog" hint={t('changeNoteHint')}>
            <Input id="note-dialog" value={note} maxLength={300} autoComplete="off" autoFocus onChange={(event) => setNote(event.target.value)} />
          </Field>
        </EditorDialog>
      ) : null}

        <div className="editor-bar sticky top-0 z-30 border-b-2 border-foreground bg-background">
          <div className="editor-row flex min-h-14 items-center gap-4 text-sm max-sm:min-h-14.5 max-sm:gap-2">
            {narrow ? (
              <Link href={cancelHref} aria-label={t('closeEditor')} className="-ml-3 grid size-11 shrink-0 place-items-center">
                <Icon name="close" className="size-5" />
              </Link>
            ) : null}
            <p role="status" className="flex min-w-0 items-center gap-2">
              {dirty || offline ? <span aria-hidden className="size-2 shrink-0 rounded-full bg-foreground" /> : null}
              <span className="truncate" title={says.long}>
                {narrow ? says.short : says.long}
              </span>
            </p>
            {together ? (
              <div className="flex min-w-0 shrink-[999] items-center gap-2 text-muted-foreground" title={together}>
                {others.slice(0, 3).map((entry) => (
                  // The ring is the colour of this person's cursor in the text.
                  <span key={entry.client_id} className="rounded-full" style={{ boxShadow: `0 0 0 2px ${entry.colour}` }}>
                    <Mark type="user" name={entry.name} />
                  </span>
                ))}
                <span className="truncate max-xl:sr-only">{together}</span>
              </div>
            ) : null}
            <div className="ml-auto flex shrink-0 items-center gap-2">
              {wide && mode === 'edit' && !comparing ? (
                <input
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  maxLength={300}
                  autoComplete="off"
                  aria-label={t('changeNote')}
                  placeholder={t('changeNote')}
                  title={t('changeNoteHint')}
                  className="min-h-10 w-45 border-b border-foreground bg-transparent placeholder:text-muted-foreground"
                />
              ) : null}
              <div ref={setMoreSlot} className="contents" />
              {narrow ? null : (
                <Link href={cancelHref} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                  {t('close')}
                </Link>
              )}
              {comparing ? null : (
                <Button
                  size="sm"
                  title={t('saveShortcut')}
                  className="max-sm:min-h-11"
                  disabled={pending || !writable || (mode === 'edit' && !dirty) || (offline && !retry)}
                  onClick={() => publish()}
                >
                  {mainLabel}
                </Button>
              )}
            </div>
          </div>
          <div ref={setToolsSlot} hidden={comparing} className="border-border sm:border-t" />
        </div>

        {/* What is typed while a page is being created would go nowhere: the form is on its way out. */}
        <div className="editor-page" inert={submitting}>
          <PlaceLine
            spaceKey={spaceKey}
            spaceName={spaceName}
            parents={parents}
            parentId={parentId}
            published={mode === 'edit'}
            moveHref={initial.pageId ? spacePageMoveHref(spaceKey, initial.pageId) : undefined}
            locked={!writable}
            onChange={(next) => {
              write('parentId', next);
              // A page is usually written for the same readers as the one above it.
              const chosen = parents.find((parent) => parent.id === next);
              if (mode === 'create' && chosen && !kindChosen.current) write('kind', chosen.kind);
            }}
          />
          <div className="editor-title">
            <TitleField
              fieldRef={titleField}
              value={title}
              size={titleClass}
              label={t('title')}
              readOnly={!writable || comparing}
              // A new page starts with its name; an edit starts wherever the reader was.
              autoFocus={mode === 'create'}
              problem={untitled && title.trim() === '' ? t('titleNeeded') : null}
              onChange={(next) => {
                setUntitled(false);
                write('title', next);
              }}
            />
          </div>
          {namesake ? (
            <p className="mt-2 text-sm">
              {t.rich('titleExists', {
                title: namesake.title,
                link: (chunks) => (
                  <a href={spacePageHref(spaceKey, namesake.id)} target="_blank" rel="noopener" className="tlink">
                    {chunks}
                  </a>
                ),
              })}
            </p>
          ) : null}

          <div ref={problems} className="mt-6 grid max-w-[44rem] gap-3 empty:hidden">
            {problem.taken ? (
              <div role="alert" className="grid gap-3 border-2 border-destructive p-4">
                <p className="font-semibold">
                  {t.rich('errorTaken', {
                    page: occupant?.title ?? resultingPath ?? '',
                    place: above?.title ?? spaceName,
                    link: (chunks) =>
                      occupant ? (
                        <a href={spacePageHref(spaceKey, occupant.id)} target="_blank" rel="noopener" className="tlink">
                          {chunks}
                        </a>
                      ) : (
                        chunks
                      ),
                  })}
                </p>
                {segmentField(t('otherAddress'))}
                <div>
                  <Button size="sm" disabled={pending || !writable} onClick={() => publish()}>
                    {t(mode === 'create' ? 'createHere' : 'publishHere')}
                  </Button>
                </div>
              </div>
            ) : null}
            {problem.error === 'forbidden' ? inform('error', t('errorForbidden')) : null}
            {problem.error === 'conflict' && !problem.taken ? inform('error', t('errorConflict')) : null}
            {problem.error === 'offline' ? inform('error', t(mode === 'create' ? 'errorOfflineNew' : 'errorOffline')) : null}
            {problem.error === 'stale_base' && !over && !comparing ? inform('error', t('errorStaleBase')) : null}
            {problem.error === 'validation' ? inform('error', problem.blockIssues ? t('errorBlocks') : (problem.message ?? t('errorValidation'))) : null}
            {problem.error === 'not_found' ? inform('error', t('errorNotFound')) : null}
            {problem.error === 'claim_lost' && lease.status !== 'lost' ? inform('error', t(solo ? 'claimLostSolo' : 'claimLost')) : null}
            {problem.error === 'rate_limited' ? inform('error', t('errorSaveTime')) : null}
            {problem.error === 'generic' ? inform('error', t('errorGeneric')) : null}
            {solo && lease.status === 'acquiring' ? inform('info', t('claimAcquiring')) : null}
            {solo && lease.status === 'conflict'
              ? inform(
                  'error',
                  <>
                    {t('claimHeldByOther', { name: lease.heldBy ?? t('claimSomeoneElse'), since: formatDateTime(format, lease.heldSince) ?? '—' })} {readOnlyLink}
                  </>,
                )
              : null}
            {solo && lease.status === 'lost' ? inform('error', t('claimLostSolo')) : null}
            {solo && lease.status === 'error' ? inform('error', t('claimError')) : null}
            {shared && status === 'paused' && !ready
              ? inform(
                  'error',
                  <>
                    {heldBy ? t('noticeHeldBefore', { name: heldBy }) : t('sessionJoining')} {readOnlyLink}
                  </>,
                )
              : null}
          </div>
          {comparing || !notice ? null : (
            <div className="editor-notice mt-6 max-w-[44rem] empty:hidden">
              <TakesBackContext value={takesBack}>{notice}</TakesBackContext>
            </div>
          )}

          {comparing ? (
            <CompareView
              base={mine.base}
              mine={mine.markdown}
              store={live.markdown!}
              fields={(Object.entries(mine.fields) as [DraftField, string][]).flatMap(([name, value]) => (value === valueOf(name) ? [] : [{ name, mine: value, theirs: valueOf(name) }]))}
              sections={parents}
              version={version}
              // Somebody has begun a new draft over that version, and it is their text now.
              drafted={snapshot?.unsaved ?? false}
              busy={pending || !writable}
              onBack={mine.asked ? () => setMine(null) : undefined}
              onEdit={(markdown, fields, over) => {
                setReturning({ ...mine, markdown, fields, over });
                setMine(null);
              }}
              onPublish={(markdown, fields) => {
                live.applyMarkdown?.(markdown);
                putBack(fields);
                void send(markdown, undefined, fields).then((sent) => {
                  if (sent && mine.textId && initial.pageId) void forget(initial.pageId, mine.textId);
                  // Not published, it goes on as a draft, with the reason above it.
                  setMine((now) => (now === mine ? null : now));
                });
              }}
            />
          ) : shared && !session ? (
            // Nothing to type into until the session says what the page is: an
            // editor opened on the form's copy would be editing a different
            // document from everybody else's.
            <p className="py-6 text-muted-foreground">{t('loadingEditor')}</p>
          ) : (
            <Returning text={writable ? returning : null} onReady={bringBack}>
              <BodyEditor
                key={session ? session.provider.clientId : solo ? published.contentHash : 'own'}
                name="body"
                initialBody={mode === 'edit' ? published.body : initial.body}
                serverIssues={problem.blockIssues ?? []}
                onBodyChange={setBody}
                handleRef={bodyEditor}
                renderPreview={renderPreviewAction}
                session={session}
                place={{ spaceKey, pageId: initial.pageId, parentId: parentId || null, kind }}
                onUploading={setUploading}
                onUnshared={setUnshared}
                templates={mode === 'create'}
                toolsSlot={toolsSlot}
                moreSlot={moreSlot}
                moreRows={(close) => (
                  <>
                    <p className="border-b border-border px-4 py-3 text-sm">
                      {says.long}
                      {together ? <span className="block">{together}</span> : null}
                    </p>
                    {mode === 'edit' ? (
                      <MenuRow
                        icon="pencil"
                        name={t('changeNoteTitle')}
                        about={note.trim() || t('changeNoteBelow')}
                        onChoose={() => {
                          close();
                          setAsking('note');
                        }}
                      />
                    ) : null}
                    {shared && dirty && others.length === 0 && status === 'live' ? (
                      <>
                        <MenuRow
                          icon="delete"
                          danger
                          name={t('discardDraft')}
                          onChoose={() => {
                            close();
                            void discard();
                          }}
                        />
                        <MenuLine />
                      </>
                    ) : null}
                  </>
                )}
              />
            </Returning>
          )}

          {comparing ? null : (
            <details className="editor-properties" open={resultingPath === 'invalid' || undefined}>
              <summary className="cursor-pointer">
                <strong>{t('properties')}</strong>{' '}
                <span className="text-muted-foreground">
                  {t(kind === 'human' ? 'propertiesHuman' : 'propertiesTechnical')}{' '}
                  {segment.trim() === '' ? t('propertiesAddressAuto') : t('propertiesAddress', { segment: slugifySegment(segment) })}
                </span>
              </summary>
              <div className="mt-5 grid max-w-[44rem] gap-5">
                <div role="group" aria-labelledby="kind-label">
                  <p id="kind-label" className="mb-2 text-sm font-semibold">
                    {t('kind')}
                  </p>
                  <div className="seg">
                    {(['human', 'technical'] as const).map((value) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={kind === value}
                        disabled={!writable}
                        onClick={() => {
                          kindChosen.current = true;
                          write('kind', value);
                        }}
                      >
                        {t(value === 'human' ? 'kindHuman' : 'kindTechnical')}
                      </button>
                    ))}
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">{t('kindHint')}</p>
                </div>
                <Field label={t('summary')} htmlFor="summary" hint={t('summaryHint')}>
                  <Input id="summary" value={summary} readOnly={!writable} onChange={(event) => write('summary', event.target.value)} maxLength={2000} />
                </Field>
                <div className="grid gap-1.5">
                  {addressIn === 'properties' ? segmentField(t('segment'), t(mode === 'create' ? 'segmentHintNew' : 'segmentHint')) : null}
                  <p className="text-sm text-muted-foreground" aria-live="polite">
                    {resultingPath === 'invalid'
                      ? t('resultingPathUnknown')
                      : resultingPath === null
                        ? null
                        : t.rich('resultingPath', { path: `${spaceKey}:${resultingPath}`, code: (chunks) => <code className="font-mono text-foreground">{chunks}</code> })}
                  </p>
                </div>
              </div>
            </details>
          )}
        </div>
    </div>
  );
}

async function forget(pageId: string, textId: string): Promise<void> {
  const data = new FormData();
  data.set('pageId', pageId);
  data.set('textId', textId);
  await deleteUnsavedTextAction({}, data).catch((error: unknown) => console.error('[pages] a set-aside text was not deleted', error));
}

/** Puts a text that waits back into the editor inside, once that editor is there. */
function Returning({ text, onReady, children }: { text: Return | null; onReady: (text: Return) => void; children: ReactNode }) {
  const ready = useEffectEvent(onReady);
  useEffect(() => {
    if (text) ready(text);
  }, [text]);
  return children;
}

/** The title as large as the page will show it, growing with its lines. Enter goes on to the text. */
function TitleField({
  fieldRef,
  value,
  size,
  label,
  autoFocus,
  readOnly,
  problem,
  onChange,
}: {
  fieldRef: React.RefObject<HTMLTextAreaElement | null>;
  value: string;
  size: string;
  label: string;
  autoFocus: boolean;
  readOnly: boolean;
  problem: string | null;
  onChange: (value: string) => void;
}) {
  useEffect(() => {
    // The browser's own autofocus would scroll the way to the page out of sight.
    if (autoFocus) fieldRef.current?.focus({ preventScroll: true });
  }, [autoFocus, fieldRef]);
  useEffect(() => {
    const element = fieldRef.current;
    if (!element) return;
    const fit = () => {
      element.style.height = 'auto';
      element.style.height = `${element.scrollHeight}px`;
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [value, fieldRef]);
  return (
    <>
    <textarea
      ref={fieldRef}
      id="title"
      rows={1}
      value={value}
      readOnly={readOnly}
      maxLength={300}
      aria-label={label}
      aria-invalid={problem !== null}
      aria-describedby={problem ? 'title-problem' : undefined}
      placeholder={label}
      onChange={(event) => onChange(event.target.value.replace(/\s*\n\s*/g, ' '))}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        document.querySelector<HTMLElement>('.visual-editor-body')?.focus();
      }}
      className={`${size} block w-full resize-none overflow-hidden bg-transparent pb-1 placeholder:text-muted-foreground`}
    />
    {problem ? (
      <p id="title-problem" role="alert" className="mt-1 text-sm font-semibold text-destructive">
        {problem}
      </p>
    ) : null}
    </>
  );
}
