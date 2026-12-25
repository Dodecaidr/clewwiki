import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from 'y-protocols/awareness';
import * as Y from 'yjs';

import { randomId } from '@/lib/random-id';

/**
 * The browser's end of a live editing session.
 *
 * It is a Yjs provider whose transport is the plainest one a browser has: an
 * `EventSource` for what arrives, `fetch` for what is sent. There is no socket
 * to keep alive and nothing for a reverse proxy to upgrade; when the stream
 * drops the browser reconnects it by itself, the server greets the connection
 * again, and the two sides exchange what each is missing.
 *
 * Three things here are not what a generic provider would do:
 *
 * - **The document is built once.** A room starts empty, and whichever browser
 *   the server asks (`hello.seed`, or a later `seed` event) builds it from the
 *   page. Everybody else waits for it. Two browsers building the same page
 *   would produce the page twice.
 * - **Updates leave in order, one request at a time**, merged while one is in
 *   flight. A typing burst becomes a handful of requests, and a refusal — the
 *   session is paused because somebody else holds the page — stops the queue
 *   with the edits still in it instead of dropping them.
 * - **Two documents are never merged.** A browser that comes back may find the
 *   page changed, or the session begun again without it. Its document is then a
 *   different one: what was typed in it is handed to the server to be set aside,
 *   and the editor starts from the page as it is.
 * - **Names and colours come from the server.** Awareness carries cursors; who
 *   a cursor belongs to is read from the participant list the server sends,
 *   keyed by Yjs client id, never from what another browser says about itself.
 */

export type SessionStatus = 'connecting' | 'live' | 'paused' | 'offline' | 'reset';

export interface Participant {
  client_id: string;
  y_client_id: number;
  user_id: string;
  name: string;
  colour: string;
}

export interface SessionBase {
  version: number;
  contentHash: string;
  body: string;
  title: string;
  segment: string;
  /** Empty for a page at the top of its space. */
  parentId: string;
  kind: 'technical' | 'human';
  summary: string;
}

function readBase(data: Record<string, unknown>): SessionBase {
  return {
    version: Number(data.version),
    contentHash: String(data.content_hash),
    body: String(data.body),
    title: String(data.title),
    segment: String(data.segment ?? ''),
    parentId: String(data.parent_id ?? ''),
    kind: data.kind === 'human' ? 'human' : 'technical',
    summary: String(data.summary ?? ''),
  };
}

/** What is saved with the text. A field left out stays as the page has it. */
export interface SavedFields {
  title?: string;
  summary?: string | null;
  segment?: string;
  parent_id?: string | null;
  page_kind?: 'technical' | 'human';
  note?: string;
}

export interface SessionSnapshot {
  status: SessionStatus;
  /** Who published last, by id; null when only the page around the text changed. */
  lastSavedById: string | null;
  /** Who holds the page instead, while paused because somebody else does. */
  heldBy: string | null;
  participants: Participant[];
  base: SessionBase | null;
  /** True once the shared document holds the page and can be edited. */
  ready: boolean;
  /** True while the session holds text that no revision has. */
  unsaved: boolean;
  /** True while the server has everything typed here. */
  sent: boolean;
  /** True once the server would not take what was typed here, however often it is sent. */
  refused: boolean;
  /** Why the session ended and under which id its text was set aside, once it has. */
  ended: { reason: string; textId: string | null } | null;
  /** Set when a save by anybody lands; the editor rebinds to the new base. */
  lastSavedBy: string | null;
}

export interface SessionProviderOptions {
  pageId: string;
  /** Builds the shared document's first state from the page's Markdown. */
  buildInitialState: (markdown: string) => Uint8Array;
  onChange: (snapshot: SessionSnapshot) => void;
  /** This document is out of date and holds nothing unsaved: join again with a new one. */
  onStale?: () => void;
}

const FLUSH_AFTER_MS = 80;
const AWARENESS_AFTER_MS = 120;
/** How long after a request that did not arrive it is sent again. */
const RETRY_AFTER_MS = 3_000;
/** How long after the server refused the stream it is asked for again. */
const RECONNECT_AFTER_MS = 5_000;
/** How often a page held by somebody else is asked for again. */
const ASK_AGAIN_MS = 15_000;

/** The most a browser sends for a page that is being closed is 64 KiB. */
const KEEPALIVE_MAX = 60_000;

/** True for an answer that will be the same however often it is asked for. */
const refusedForGood = (status: number): boolean => status === 400 || status === 413 || status === 422;

/** True when `doc` already holds everything in `update`, deletions included. */
function holds(state: Uint8Array, update: Uint8Array): boolean {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, state);
  const has = Y.snapshotContainsUpdate(Y.snapshot(doc), update);
  doc.destroy();
  return has;
}

const toBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
};

const fromBase64 = (value: string): Uint8Array => {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
};

export class SessionProvider {
  readonly doc = new Y.Doc();
  readonly awareness = new Awareness(this.doc);
  readonly clientId = randomId();

  private readonly url: string;
  private source: EventSource | null = null;
  private snapshot: SessionSnapshot = {
    status: 'connecting',
    heldBy: null,
    participants: [],
    base: null,
    ready: false,
    unsaved: false,
    sent: true,
    refused: false,
    ended: null,
    lastSavedBy: null,
    lastSavedById: null,
  };
  private outgoing: Uint8Array[] = [];
  private sending = false;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private awarenessTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly askTimer: ReturnType<typeof setInterval>;
  private destroyed = false;
  /** The version this document was built from or last saved as. */
  private own: { version: number; contentHash: string } | null = null;
  /** True while this document may hold text that no revision has. */
  private typed = false;
  /** Whether this person waits for the page, rather than has left the tab open. */
  private wanted = true;

  constructor(private readonly options: SessionProviderOptions) {
    this.url = `/api/v1/pages/${options.pageId}/collab`;
    this.doc.on('update', this.onDocUpdate);
    this.awareness.on('update', this.onAwarenessUpdate);
    this.askTimer = setInterval(() => {
      if (this.wanted && this.snapshot.status === 'paused' && this.snapshot.heldBy !== null) void this.ask();
    }, ASK_AGAIN_MS);
    if (typeof window !== 'undefined') window.addEventListener('pagehide', this.onPageHide);
    this.connect();
  }

  get state(): SessionSnapshot {
    return this.snapshot;
  }

  /** The name and colour of the person a cursor belongs to, as the server knows them. */
  participantOf(yClientId: number): Participant | undefined {
    return this.snapshot.participants.find((entry) => entry.y_client_id === yClientId);
  }

  private set(patch: Partial<SessionSnapshot>): void {
    // A reset is final. The stream that announces it and the request that was
    // refused because of it finish in either order, and the refusal must not
    // turn "this document is gone, load the page again" back into "paused".
    const next = this.snapshot.status === 'reset' ? { ...patch, status: 'reset' as const, ready: false } : patch;
    this.snapshot = { ...this.snapshot, ...next };
    if (!this.destroyed) this.options.onChange(this.snapshot);
  }

  /* ---------------- incoming ---------------- */

  private connect(): void {
    this.reconnectTimer = null;
    if (this.destroyed) return;
    const source = new EventSource(`${this.url}?client=${this.clientId}&y=${this.doc.clientID}`);
    this.source = source;
    const on = (name: string, handler: (data: Record<string, unknown>) => void): void =>
      source.addEventListener(name, (event) => {
        try {
          handler(JSON.parse((event as MessageEvent<string>).data) as Record<string, unknown>);
        } catch (error) {
          console.error('[collab] bad event', name, error);
        }
      });

    on('hello', (data) => this.onHello(data));
    on('update', (data) => this.onRemoteUpdate(fromBase64(String(data.update))));
    on('awareness', (data) => applyAwarenessUpdate(this.awareness, fromBase64(String(data.update)), this));
    on('participants', (data) => this.set({ participants: data.participants as Participant[] }));
    on('seed', () => this.seed());
    on('status', (data) => {
      const waited = this.snapshot.status === 'paused' && this.snapshot.heldBy !== null && this.wanted;
      const free = data.status === 'paused' && typeof data.held_by !== 'string';
      this.set({ status: data.status as SessionStatus, heldBy: (data.held_by as string | null) ?? null });
      if (data.status === 'live') this.scheduleFlush();
      else if (free && waited) void this.ask();
      // Given back because nobody typed: a tab left open does not take it again by itself.
      else if (free) this.wanted = false;
    });
    on('saved', (data) => {
      this.own = { version: Number(data.version), contentHash: String(data.content_hash) };
      // The server speaks of the document it has: what has not reached it yet was not saved.
      this.typed = Boolean(data.unsaved) || this.outgoing.length > 0 || this.sending;
      this.set({
        base: readBase(data),
        unsaved: this.typed,
        lastSavedBy: String((data.by as { name?: string } | undefined)?.name ?? ''),
        lastSavedById: (data.by as { user_id?: string } | null | undefined)?.user_id ?? null,
      });
    });
    on('reset', (data) => {
      this.set({
        status: 'reset',
        ready: false,
        ended: { reason: String(data.reason ?? ''), textId: typeof data.text_id === 'string' ? data.text_id : null },
      });
      this.close();
    });

    source.onerror = () => {
      if (this.snapshot.status === 'reset' || source !== this.source) return;
      // The browser retries a dropped stream by itself. A closed one was refused,
      // which a proxy also does while the server restarts, so it is asked again.
      if (source.readyState === EventSource.CLOSED) this.reconnect();
      if (source.readyState === EventSource.CLOSED || this.snapshot.status !== 'connecting') this.set({ status: 'offline' });
    };
  }

  private reconnect(): void {
    this.close();
    if (this.reconnectTimer || this.destroyed) return;
    this.reconnectTimer = setTimeout(() => this.connect(), RECONNECT_AFTER_MS);
  }

  /** True when this browser holds a document that did not grow from the same one as `state`. */
  private foreign(state: Uint8Array): boolean {
    const mine = Y.decodeStateVector(Y.encodeStateVector(this.doc));
    if (mine.size === 0) return false;
    // Whoever builds a document leaves their id in it, and so in every copy of it.
    for (const client of Y.decodeStateVector(Y.encodeStateVectorFromUpdate(state)).keys()) {
      if (mine.has(client)) return false;
    }
    return true;
  }

  /** Leaves a document that is out of date, after handing over what was typed in it. */
  private async leaveStale(): Promise<void> {
    if (!this.typed || !this.own) {
      this.close();
      if (this.options.onStale) this.options.onStale();
      else this.set({ status: 'reset', ready: false });
      return;
    }
    this.set({ status: 'offline', ready: false });
    const response = await this.post({
      kind: 'aside',
      version: this.own.version,
      update: toBase64(Y.encodeStateAsUpdate(this.doc)),
    });
    if (this.destroyed) return;
    if (!response || response.status >= 500 || response.status === 404) {
      // Still only here: greeted again, it is offered again.
      this.reconnect();
      return;
    }
    // Refused for good, it goes on without a copy there: the editor has it.
    const kept = response.ok ? ((await response.json().catch(() => null)) as { text_id?: string } | null) : null;
    this.close();
    this.set({ status: 'reset', ready: false, ended: { reason: 'page_changed', textId: kept?.text_id ?? null } });
  }

  private onHello(data: Record<string, unknown>): void {
    const base = readBase(data.base as Record<string, unknown>);
    const state = typeof data.state === 'string' ? fromBase64(data.state) : null;
    const empty = Y.encodeStateVector(this.doc).byteLength <= 1;
    // With a document on the server, only another document is out of date: one
    // that grew from the same is brought up to date below. With none there, this
    // one may stand in for it only while the page is what it was built from.
    if (!empty && (state ? this.foreign(state) : this.own?.contentHash !== base.contentHash)) {
      void this.leaveStale();
      return;
    }
    this.own = { version: base.version, contentHash: base.contentHash };
    // With a document on the server, what it lacks of this one is found below.
    this.typed = Boolean(data.unsaved) || (this.typed && !state);
    if (state) Y.applyUpdate(this.doc, state, this);
    if (typeof data.awareness === 'string') {
      applyAwarenessUpdate(this.awareness, fromBase64(data.awareness), this);
    }

    this.set({
      status: data.status as SessionStatus,
      heldBy: (data.held_by as string | null) ?? null,
      participants: data.participants as Participant[],
      base,
      ready: Boolean(data.seeded),
      unsaved: this.typed,
    });

    if (state) this.sendMissingFrom(state);
    if (data.seed === true) this.seed();
    // Let everybody know where this cursor is, again, after a reconnect.
    if (this.awareness.getLocalState() !== null) this.scheduleAwareness();
  }

  private onRemoteUpdate(update: Uint8Array): void {
    // Somebody else has built the document this browser was waiting for.
    if (!this.snapshot.ready && this.foreign(update)) {
      void this.leaveStale();
      return;
    }
    Y.applyUpdate(this.doc, update, this);
    // The server passes nothing on before the document exists, so the first
    // update to reach a browser that was told to wait is the document itself.
    if (this.snapshot.ready || !this.snapshot.base) return;
    this.set({ ready: true });
    this.sendMissingFrom(update);
  }

  /**
   * After a reconnect: whatever was typed while the stream was down is in this
   * document and not in the server's. Sends exactly that.
   */
  private sendMissingFrom(state: Uint8Array): void {
    if (holds(state, Y.encodeStateAsUpdate(this.doc))) return;
    this.typed = true;
    this.set({ unsaved: true });
    this.enqueue(Y.encodeStateAsUpdate(this.doc, Y.encodeStateVectorFromUpdate(state)));
  }

  /** Builds the document from the page, or offers the one this browser already has. */
  private seed(): void {
    const base = this.snapshot.base;
    if (!base || this.snapshot.ready) return;
    const local = Y.encodeStateAsUpdate(this.doc);
    // After a server restart the room is empty and this browser is not: its
    // document is the session, and building a second one would double the page.
    const update = local.byteLength > 2 ? local : this.options.buildInitialState(base.body);
    if (local.byteLength <= 2) Y.applyUpdate(this.doc, update, this);
    void this.post({ kind: 'seed', update: toBase64(update), unsaved: this.typed }).then((response) => {
      if (!response?.ok) {
        if (response && refusedForGood(response.status)) this.set({ refused: true });
        return;
      }
      this.set({ ready: true });
      // Typed while the seed was on its way.
      if (this.outgoing.length > 0) this.scheduleFlush();
    });
  }

  /* ---------------- outgoing ---------------- */

  private onDocUpdate = (update: Uint8Array, origin: unknown): void => {
    if (origin === this) return;
    this.typed = true;
    this.enqueue(update);
    this.set({ unsaved: true });
  };

  private enqueue(update: Uint8Array): void {
    this.outgoing.push(update);
    if (this.snapshot.sent) this.set({ sent: false });
    this.scheduleFlush();
  }

  private scheduleFlush(after = FLUSH_AFTER_MS): void {
    if (this.flushTimer || this.destroyed) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flush();
    }, after);
  }

  private async flush(): Promise<void> {
    if (this.sending || this.outgoing.length === 0 || !this.snapshot.ready) return;
    this.sending = true;
    const batch = this.outgoing.splice(0);
    const merged = batch.length === 1 ? batch[0]! : Y.mergeUpdates(batch);
    const response = await this.post({ kind: 'update', update: toBase64(merged) });
    this.sending = false;

    if (!response?.ok) {
      // Kept, in order, for when the session is live again or the stream is back.
      this.outgoing.unshift(merged);
      if (response?.status === 409) {
        const details = (await response.json().catch(() => null)) as {
          error?: { details?: { held_by?: string | null } };
        } | null;
        this.wanted = true;
        this.set({ status: 'paused', heldBy: details?.error?.details?.held_by ?? null });
      } else if (response?.status === 404) {
        // The server no longer knows this connection; the stream's reconnect
        // will greet it again and the queue goes out after that.
        this.set({ status: 'offline' });
      } else if (!response || response.status >= 500) {
        // The stream may not have noticed yet, or may never: say so now, and
        // keep trying rather than wait to be greeted.
        this.set({ status: 'offline' });
        this.scheduleFlush(RETRY_AFTER_MS);
      } else if (refusedForGood(response.status)) {
        this.set({ refused: true });
      }
      return;
    }
    if (this.snapshot.status === 'offline' && this.source?.readyState === 1) this.set({ status: 'live' });
    if (this.outgoing.length > 0) this.scheduleFlush();
    else this.set({ sent: true, refused: false });
  }

  private onAwarenessUpdate = (_changes: unknown, origin: unknown): void => {
    if (origin === this) return;
    this.scheduleAwareness();
  };

  private scheduleAwareness(): void {
    if (this.awarenessTimer || this.destroyed) return;
    this.awarenessTimer = setTimeout(() => {
      this.awarenessTimer = null;
      // Only ever this browser's own state: the server refuses anything else.
      const update = encodeAwarenessUpdate(this.awareness, [this.doc.clientID]);
      void this.post({ kind: 'awareness', update: toBase64(update) });
    }, AWARENESS_AFTER_MS);
  }

  /** The tab is going: what has not left yet goes now, as far as a browser lets a request outlive its page. */
  private onPageHide = (): void => {
    if (this.outgoing.length === 0 || !this.snapshot.ready) return;
    const update = toBase64(Y.mergeUpdates(this.outgoing));
    if (update.length < KEEPALIVE_MAX) void this.post({ kind: 'update', update }, true);
  };

  private async post(message: Record<string, unknown>, keepalive = false): Promise<Response | null> {
    if (this.destroyed) return null;
    try {
      return await fetch(this.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client: this.clientId, ...message }),
        keepalive,
      });
    } catch {
      return null;
    }
  }

  /** Asks for the page back after a pause. */
  async resume(): Promise<boolean> {
    this.wanted = true;
    return this.ask();
  }

  private async ask(): Promise<boolean> {
    const response = await this.post({ kind: 'resume' });
    if (!response?.ok) return false;
    const body = (await response.json()) as { status: SessionStatus };
    this.set({ status: body.status });
    if (body.status === 'live') this.scheduleFlush();
    return body.status === 'live';
  }

  /**
   * Saves the session's text as a revision by this person. `body` is the shared
   * document as Markdown, serialised by the caller just now; the state vector
   * says exactly which document that was, so that what somebody else typed a
   * moment later is not reported as saved.
   */
  async save(body: string, fields: SavedFields = {}): Promise<Response | null> {
    // What is still queued is part of the text being saved: send it first.
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    await this.flush();
    return this.post({
      kind: 'save',
      body,
      state_vector: this.stateVector(),
      ...fields,
    });
  }

  /**
   * Puts the draft away and ends the session. Under which id it was kept, if
   * there was anything to keep; null when it was not put away: somebody else is
   * in the session, or there is no answer.
   */
  async discard(): Promise<{ textId: string | null } | null> {
    if (!(await this.drain())) return null;
    const response = await this.post({ kind: 'discard' });
    if (!response?.ok) return null;
    return { textId: ((await response.json()) as { text_id: string | null }).text_id };
  }

  /** Which document this is, deletions included, for a save made through the page form. */
  stateVector(): string {
    return toBase64(Y.encodeSnapshot(Y.snapshot(this.doc)));
  }

  /** Sends what is queued now; the page form calls it before it submits. False when it could not be sent. */
  async drain(): Promise<boolean> {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    await this.flush();
    return this.snapshot.status !== 'offline';
  }

  private close(): void {
    this.source?.close();
    this.source = null;
  }

  destroy(): void {
    // The last words of an editor that is closed inside the application.
    this.onPageHide();
    this.destroyed = true;
    if (typeof window !== 'undefined') window.removeEventListener('pagehide', this.onPageHide);
    clearInterval(this.askTimer);
    if (this.flushTimer) clearTimeout(this.flushTimer);
    if (this.awarenessTimer) clearTimeout(this.awarenessTimer);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.close();
    this.doc.off('update', this.onDocUpdate);
    this.awareness.off('update', this.onAwarenessUpdate);
    this.awareness.destroy();
    this.doc.destroy();
  }
}
