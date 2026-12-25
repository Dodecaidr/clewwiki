import 'server-only';

import { eq } from 'drizzle-orm';
import { pageCollabStates, pages } from '@clewwiki/db';
import * as decoding from 'lib0/decoding';
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness';
import * as Y from 'yjs';

import { LIVE_SESSION } from './label';
import { recordAudit } from '../audit';
import { acquireClaim, getActiveClaimsForPage, releaseClaim } from '../claims/service';
import type { ClaimRecord } from '../claims/service';
import { getDatabase } from '../db';
import { PageServiceError, isPageServiceError } from '../pages/errors';
import { computeContentHash } from '../pages/content';
import { lastSegment } from '../pages/paths';
import { getPageById, requirePage, updatePage } from '../pages/service';
import type { PageRecord } from '../pages/service';
import { keepAside, setAside, setAsideOutdated } from './unsaved';

/**
 * Live editing sessions: several people in one page at once.
 *
 * A room is one page's shared document (a Yjs `Y.Doc`), the people connected to
 * it, and **one claim held for all of them**. That last part is what keeps this
 * feature inside the product's write protocol instead of beside it:
 *
 * - People in a room do not contend with each other — the CRDT merges their
 *   edits — and the room contends with everybody else exactly as one writer
 *   would. An agent that tries to claim the page gets the `CONFLICT` it has
 *   always got, naming the session and who is in it. Nothing about an agent's
 *   protocol changes, and an agent never joins a room.
 * - Saving is an ordinary `updatePage` under the room's claim, with the person
 *   who saved as the author: validation, revisions, audit and review all see a
 *   write like any other. The server never turns the shared document into
 *   Markdown — the browser that saves does, with the same bridge that keeps an
 *   agent's page byte for byte — so the server needs no editor schema and
 *   treats the document as opaque bytes.
 * - A room that nobody has typed in gives its claim back and becomes `paused`,
 *   whether or not it holds a draft: a version is written only when a person
 *   publishes one, so waiting for that would let a forgotten tab hold a page
 *   hostage. The draft is stored first. If the page is written meanwhile, the
 *   draft is set aside and whoever comes back is shown both.
 *
 * The claim's holder is an identity of the room's own (`collab:<pageId>`), not
 * a person, so nothing has to change hands when whoever opened the session
 * leaves. Its label names the people present and is what presence shows.
 *
 * Rooms live in this process's memory. Like the rate limiters, that is correct
 * for one application process, which is what an instance runs; the unsaved state
 * is also written to `page_collab_states`, so a restart loses a connection and
 * not anybody's text.
 */

/** Largest single update accepted from a browser, in bytes: a page of the greatest length, as the document it becomes. */
export const MAX_UPDATE_BYTES = 8 * 1024 * 1024;
/** Largest shared document kept, as an encoded state, in bytes. */
export const MAX_STATE_BYTES = 16 * 1024 * 1024;
/** Most connections one room takes. */
export const MAX_CLIENTS_PER_ROOM = 24;
/** Most rooms this process keeps at once. */
export const MAX_ROOMS = 200;

/** How long a room goes without an edit before it stops renewing its claim. */
const IDLE_MS = 5 * 60 * 1000;
/** How often an active room renews its claim; well inside the shortest TTL. */
const RENEW_EVERY_MS = 60 * 1000;
/** How often a paused room looks at what has become of its page. */
const WATCH_EVERY_MS = 15 * 1000;
/** How long after the last update the unsaved state is written to the database. */
const PERSIST_AFTER_MS = 2_000;

/** Stable colours for cursors, assigned by the server in order of arrival. */
const COLOURS = ['#2a78d6', '#eb6834', '#1baf7a', '#c98500', '#d55181', '#4a3aa7', '#008300', '#e34948'];

export type RoomStatus = 'live' | 'paused';

export interface RoomUser {
  id: string;
  name: string;
}

export interface Participant {
  client_id: string;
  /** The Yjs client id of that browser's document: what a cursor is keyed by. */
  y_client_id: number;
  user_id: string;
  name: string;
  colour: string;
}

export interface RoomEvent {
  event:
    | 'hello'
    | 'update'
    | 'awareness'
    | 'participants'
    | 'seed'
    | 'saved'
    | 'status'
    | 'reset';
  data: Record<string, unknown>;
}

interface RoomClient {
  id: string;
  user: RoomUser;
  yClientId: number;
  colour: string;
  send: (event: RoomEvent) => void;
  /** Ends this browser's stream from the server's side. */
  close: () => void;
}

interface RoomBase {
  version: number;
  contentHash: string;
  /**
   * The Markdown of that version. Every browser needs it, not only the one that
   * builds the document: it is what unchanged blocks are written back from,
   * byte for byte, when somebody saves.
   */
  body: string;
  title: string;
  /** The rest of what a draft can change, as that version has it. */
  segment: string;
  parentId: string | null;
  kind: PageRecord['kind'];
  summary: string | null;
}

const baseOf = (page: PageRecord): RoomBase => ({
  version: page.version,
  contentHash: page.contentHash,
  body: page.body,
  title: page.title,
  segment: lastSegment(page.path),
  parentId: page.parentId,
  kind: page.kind,
  summary: page.summary,
});

/** A base as browsers are told of it. */
const baseData = (base: RoomBase) => ({
  version: base.version,
  content_hash: base.contentHash,
  body: base.body,
  title: base.title,
  segment: base.segment,
  parent_id: base.parentId,
  kind: base.kind,
  summary: base.summary,
});

interface Room {
  pageId: string;
  workspaceId: string;
  spaceId: string;
  doc: Y.Doc;
  awareness: Awareness;
  clients: Map<string, RoomClient>;
  base: RoomBase;
  /** True once the document holds the content of `base`, or edits on top of it. */
  seeded: boolean;
  /** The client asked to build the document from the page. One at a time. */
  seeder: string | null;
  claim: ClaimRecord | null;
  status: RoomStatus;
  /** Who holds the page instead, while paused because somebody else does. */
  heldBy: string | null;
  dirty: boolean;
  /** Who typed since the last save, the latest last. */
  writers: Map<string, RoomUser>;
  /** Bytes of updates taken in so far: a cheap upper bound on the document's size. */
  receivedBytes: number;
  lastEditAt: number;
  colourCursor: number;
  renewTimer: ReturnType<typeof setInterval> | null;
  persistTimer: ReturnType<typeof setTimeout> | null;
  /** Settled once nobody is publishing: one at a time, or the second would be over an old version. */
  saving: Promise<void>;
}

declare global {
  var __clewwikiCollabRooms: Map<string, Room> | undefined;
}

function rooms(): Map<string, Room> {
  globalThis.__clewwikiCollabRooms ??= new Map();
  return globalThis.__clewwikiCollabRooms;
}

const toBase64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');

export function fromBase64(value: string, limit: number): Uint8Array {
  // Four characters of base64 carry three bytes; refuse by length before decoding.
  if (value.length > Math.ceil(limit / 3) * 4 + 4) {
    throw new PageServiceError('validation', 'The update is larger than a live session accepts', {
      max_bytes: limit,
    });
  }
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(value)) {
    throw new PageServiceError('validation', 'The update is not base64');
  }
  return new Uint8Array(Buffer.from(value, 'base64'));
}

function sessionActor(room: Pick<Room, 'pageId' | 'clients'>) {
  const names = [...new Set([...room.clients.values()].map((client) => client.user.name))];
  return {
    type: 'user' as const,
    id: `collab:${room.pageId}`,
    label: names.length === 0 ? LIVE_SESSION : `${LIVE_SESSION}: ${names.join(', ')}`.slice(0, 200),
  };
}

function participantsOf(room: Room): Participant[] {
  return [...room.clients.values()].map((client) => ({
    client_id: client.id,
    y_client_id: client.yClientId,
    user_id: client.user.id,
    name: client.user.name,
    colour: client.colour,
  }));
}

function broadcast(room: Room, event: RoomEvent, except?: string): void {
  for (const client of room.clients.values()) {
    if (client.id !== except) client.send(event);
  }
}

/** What the page now is, and whether the session holds more than that. */
function savedEvent(room: Room, by: RoomUser | null): RoomEvent {
  return {
    event: 'saved',
    data: { ...baseData(room.base), unsaved: room.dirty, by: by && { user_id: by.id, name: by.name } },
  };
}

function statusEvent(room: Room): RoomEvent {
  return { event: 'status', data: { status: room.status, held_by: room.heldBy } };
}

/* ------------------------------------------------------------------ */
/* Claim                                                               */
/* ------------------------------------------------------------------ */

/**
 * Takes, or extends, the room's claim. Re-acquiring as the same holder is how a
 * claim is renewed *and* how its label is brought up to date with who is in the
 * room. A conflict — somebody else holds the page — pauses the room and says who.
 */
async function holdClaim(room: Room): Promise<boolean> {
  try {
    const { claim } = await acquireClaim({
      workspaceId: room.workspaceId,
      pageId: room.pageId,
      actor: sessionActor(room),
    });
    // A claim taken afresh starts from the page as it is now. If that is not
    // the page this room was editing, somebody wrote while the room had no
    // claim, and the room's document is about a text that no longer exists.
    if (claim.baseContentHash !== room.base.contentHash) {
      await releaseClaim({
        workspaceId: room.workspaceId,
        claimId: claim.id,
        actor: sessionActor(room),
      }).catch(() => undefined);
      await resetRoom(room, 'page_changed');
      return false;
    }
    room.claim = claim;
    room.status = 'live';
    room.heldBy = null;
    await followProperties(room);
    return true;
  } catch (error) {
    if (!isPageServiceError(error)) throw error;
    room.claim = null;
    room.status = 'paused';
    const holder = error.details?.['held_by'];
    room.heldBy = typeof holder === 'string' ? holder : null;
    return false;
  }
}

/**
 * The text is the one being edited; the title, the summary or the place may not
 * be any more. The draft goes on, over the page as it now is.
 */
async function followProperties(room: Room): Promise<void> {
  const page = await getPageById(room.workspaceId, room.pageId);
  if (!page || page.contentHash !== room.base.contentHash) return;
  const next = baseOf(page);
  if (JSON.stringify(next) === JSON.stringify(room.base)) return;
  room.base = next;
  broadcast(room, savedEvent(room, null));
}

async function dropClaim(room: Room): Promise<void> {
  const claim = room.claim;
  room.claim = null;
  if (!claim) return;
  await releaseClaim({
    workspaceId: room.workspaceId,
    claimId: claim.id,
    actor: sessionActor(room),
  }).catch(() => undefined);
}

/**
 * While the room does not hold the page: whether somebody else does, and
 * whether the page still is the one being edited. Without this, whoever comes
 * back to a paused tab finds out only after typing in it.
 */
async function watchPage(room: Room): Promise<void> {
  const [[page], claims] = await Promise.all([
    getDatabase().select({ contentHash: pages.contentHash }).from(pages).where(eq(pages.id, room.pageId)),
    getActiveClaimsForPage(room.workspaceId, room.pageId),
  ]);
  // It may have been taken again, or have ended, in the meantime.
  if (!page || room.status !== 'paused' || rooms().get(room.pageId) !== room) return;
  if (page.contentHash !== room.base.contentHash) {
    await resetRoom(room, 'page_changed');
    return;
  }
  const holder = claims.find((claim) => claim.holderId !== sessionActor(room).id);
  const heldBy = holder?.holderLabel ?? null;
  if (heldBy === room.heldBy) return;
  room.heldBy = heldBy;
  broadcast(room, statusEvent(room));
}

/**
 * One turn of the room's clock: give the page back if nobody is typing,
 * otherwise extend the claim. A draft that cannot be stored keeps the page:
 * this process is then the only place it exists.
 */
async function renewRoom(room: Room): Promise<void> {
  if (room.status !== 'live') return watchPage(room);
  const typedAt = room.lastEditAt;
  if (Date.now() - typedAt > IDLE_MS && (await persist(room)) && room.lastEditAt === typedAt) {
    await dropClaim(room);
    room.status = 'paused';
    room.heldBy = null;
    broadcast(room, statusEvent(room));
    return;
  }
  const before = room.status;
  await holdClaim(room);
  if (rooms().has(room.pageId) && room.status !== before) broadcast(room, statusEvent(room));
}

function startRenewing(room: Room): void {
  if (room.renewTimer) return;
  let turnedAt = Date.now();
  room.renewTimer = setInterval(() => {
    if (room.status === 'live' && Date.now() - turnedAt < RENEW_EVERY_MS) return;
    turnedAt = Date.now();
    void renewRoom(room).catch((error: unknown) => console.error('[collab] claim renewal failed', error));
  }, WATCH_EVERY_MS);
  // A timer must not keep a process alive that is otherwise done.
  room.renewTimer.unref?.();
}

/* ------------------------------------------------------------------ */
/* Persistence                                                         */
/* ------------------------------------------------------------------ */

/** Stores the room's draft, if it has one. False when there is one and it is too large to store. */
async function persist(room: Room): Promise<boolean> {
  if (!room.seeded || !room.dirty) return true;
  const state = Y.encodeStateAsUpdate(room.doc);
  if (state.byteLength > MAX_STATE_BYTES) return false;
  const values = {
    pageId: room.pageId,
    workspaceId: room.workspaceId,
    baseVersion: room.base.version,
    baseContentHash: room.base.contentHash,
    state,
    updatedAt: new Date(),
  };
  await getDatabase()
    .insert(pageCollabStates)
    .values(values)
    .onConflictDoUpdate({ target: pageCollabStates.pageId, set: values });
  return true;
}

function schedulePersist(room: Room): void {
  if (room.persistTimer) return;
  room.persistTimer = setTimeout(() => {
    room.persistTimer = null;
    void persist(room).catch((error: unknown) => console.error('[collab] persist failed', error));
  }, PERSIST_AFTER_MS);
  room.persistTimer.unref?.();
}

async function forgetPersisted(pageId: string): Promise<void> {
  await getDatabase().delete(pageCollabStates).where(eq(pageCollabStates.pageId, pageId));
}

/* ------------------------------------------------------------------ */
/* Lifecycle                                                           */
/* ------------------------------------------------------------------ */

function newRoom(page: PageRecord): Room {
  const doc = new Y.Doc();
  const awareness = new Awareness(doc);
  // The server has no cursor of its own.
  awareness.setLocalState(null);
  return {
    pageId: page.id,
    workspaceId: page.workspaceId,
    spaceId: page.spaceId,
    doc,
    awareness,
    clients: new Map(),
    base: baseOf(page),
    seeded: false,
    seeder: null,
    claim: null,
    status: 'paused',
    heldBy: null,
    dirty: false,
    writers: new Map(),
    receivedBytes: 0,
    lastEditAt: Date.now(),
    colourCursor: 0,
    renewTimer: null,
    persistTimer: null,
    saving: Promise.resolve(),
  };
}

function destroyRoom(room: Room): void {
  if (room.renewTimer) clearInterval(room.renewTimer);
  if (room.persistTimer) clearTimeout(room.persistTimer);
  room.renewTimer = null;
  room.persistTimer = null;
  room.awareness.destroy();
  room.doc.destroy();
  // Its page may have another room by now.
  if (rooms().get(room.pageId) === room) rooms().delete(room.pageId);
}

/** The room's document, as it is set aside. */
const asideOf = (room: Room) => ({
  pageId: room.pageId,
  workspaceId: room.workspaceId,
  baseVersion: room.base.version,
  state: Y.encodeStateAsUpdate(room.doc),
  typedAt: new Date(room.lastEditAt),
});

/**
 * Ends a room whose document no longer describes the page — the page was
 * written by somebody else while the room held no claim. Everybody is told to
 * load the page again; there is nothing to merge a CRDT of the old text into.
 * What they had typed is set aside first, so that it is there when they do.
 */
async function resetRoom(room: Room, reason: string, kept: string | null = null): Promise<string | null> {
  const unsaved = room.dirty && room.seeded ? asideOf(room) : null;
  destroyRoom(room);
  let textId = kept;
  try {
    if (unsaved) textId = await setAside(unsaved);
    else await forgetPersisted(room.pageId);
  } catch (error) {
    // The stored state, if there is one, is still there for the next reader.
    console.error('[collab] unsaved text could not be set aside', error);
  }
  broadcast(room, { event: 'reset', data: { reason, text_id: textId } });
  return textId;
}

/**
 * Puts the draft away: the page is edited from its published version again, and
 * what was typed is kept with the other unsaved texts. Refused while somebody
 * else is in the session, whose text it is as well.
 */
export async function discardRoom(pageId: string, clientId: string, userId: string): Promise<string | null> {
  const { room } = requireClient(pageId, clientId, userId);
  if ([...room.clients.values()].some((client) => client.user.id !== userId)) {
    throw new PageServiceError('conflict', 'Somebody else is editing this page, and the draft is theirs as well', {
      reason: 'not_alone',
    });
  }
  // Kept first: if that fails, the draft stays where it is.
  let textId: string | null = null;
  if (room.dirty && room.seeded) {
    textId = await setAside({ ...asideOf(room), discarded: true });
    room.dirty = false;
  }
  await dropClaim(room);
  return resetRoom(room, 'discarded', textId);
}

async function openRoom(page: PageRecord): Promise<Room> {
  const existing = rooms().get(page.id);
  if (existing) return existing;
  if (rooms().size >= MAX_ROOMS) {
    throw new PageServiceError('conflict', 'This instance has too many live editing sessions open', {
      reason: 'too_many_rooms',
    });
  }

  const room = newRoom(page);
  const [saved] = await getDatabase()
    .select({
      baseContentHash: pageCollabStates.baseContentHash,
      state: pageCollabStates.state,
    })
    .from(pageCollabStates)
    .where(eq(pageCollabStates.pageId, page.id))
    .limit(1);
  if (saved) {
    if (saved.baseContentHash === page.contentHash) {
      // Somebody's unsaved text, against the very version it was typed over.
      Y.applyUpdate(room.doc, saved.state);
      room.receivedBytes = saved.state.byteLength;
      room.seeded = true;
      room.dirty = true;
    } else {
      await setAsideOutdated(page);
    }
  }

  // Two requests can both find no room; the second one in keeps the first's.
  const raced = rooms().get(page.id);
  if (raced) {
    room.doc.destroy();
    return raced;
  }
  rooms().set(page.id, room);

  room.awareness.on(
    'update',
    ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
      const changed = [...added, ...updated, ...removed];
      if (changed.length === 0) return;
      broadcast(
        room,
        { event: 'awareness', data: { update: toBase64(encodeAwarenessUpdate(room.awareness, changed)) } },
        typeof origin === 'string' ? origin : undefined,
      );
    },
  );
  return room;
}

export interface JoinInput {
  workspaceId: string;
  pageId: string;
  clientId: string;
  yClientId: number;
  user: RoomUser;
  send: (event: RoomEvent) => void;
  close: () => void;
}

/** Connects a browser to the room of a page, opening the room if it is the first. */
export async function joinRoom(input: JoinInput): Promise<void> {
  const page = await requirePage(input.workspaceId, input.pageId);
  let room = await openRoom(page);
  // The last person out may have closed it a moment ago.
  while (rooms().get(page.id) !== room) room = await openRoom(page);

  if (room.clients.size >= MAX_CLIENTS_PER_ROOM && !room.clients.has(input.clientId)) {
    throw new PageServiceError('conflict', 'This editing session is full', { reason: 'room_full' });
  }

  const previous = room.clients.get(input.clientId);
  const client: RoomClient = {
    id: input.clientId,
    user: input.user,
    yClientId: input.yClientId,
    colour: previous?.colour ?? COLOURS[room.colourCursor++ % COLOURS.length]!,
    send: input.send,
    close: input.close,
  };
  room.clients.set(client.id, client);

  // Joining is interest in editing: take the claim if the room has none, and
  // refresh its label with the new name either way.
  await holdClaim(room);
  if (rooms().get(room.pageId) !== room) return; // reset by holdClaim: the page had changed
  startRenewing(room);

  if (!room.seeded && room.seeder === null) room.seeder = client.id;

  client.send({
    event: 'hello',
    data: {
      client_id: client.id,
      base: baseData(room.base),
      seeded: room.seeded,
      seed: room.seeder === client.id,
      state: room.seeded ? toBase64(Y.encodeStateAsUpdate(room.doc)) : null,
      awareness: toBase64(
        encodeAwarenessUpdate(room.awareness, [...room.awareness.getStates().keys()]),
      ),
      unsaved: room.dirty,
      status: room.status,
      held_by: room.heldBy,
      participants: participantsOf(room),
    },
  });
  broadcast(room, { event: 'participants', data: { participants: participantsOf(room) } }, client.id);
}

/** Disconnects a browser. The last one out leaves the room to be closed. */
export async function leaveRoom(pageId: string, clientId: string, send?: RoomClient['send']): Promise<void> {
  const room = rooms().get(pageId);
  const client = room?.clients.get(clientId);
  if (!room || !client) return;
  // A reconnect replaces the connection under the same id; the old stream
  // closing afterwards must not take the new one with it.
  if (send && client.send !== send) return;

  const { label } = sessionActor(room);
  room.clients.delete(clientId);
  removeAwarenessStates(room.awareness, [client.yClientId], 'server');

  if (room.seeder === clientId) {
    room.seeder = null;
    const next = room.seeded ? undefined : room.clients.values().next().value;
    if (next) {
      room.seeder = next.id;
      next.send({ event: 'seed', data: {} });
    }
  }

  if (room.clients.size > 0) {
    broadcast(room, { event: 'participants', data: { participants: participantsOf(room) } });
    if (room.status === 'live') await holdClaim(room);
    return;
  }

  // Nobody left. Unsaved text is written down and the claim is left to lapse,
  // so whoever comes back soon finds the page still theirs; it lasts as long as
  // an open tab nobody types in would keep it. A clean room gives the page back
  // at once.
  if (room.dirty) {
    await persist(room).catch((error: unknown) => console.error('[collab] persist failed', error));
    if (room.claim && room.clients.size === 0) {
      const left = Math.max(1, Math.ceil((room.lastEditAt + IDLE_MS - Date.now()) / 1000));
      await acquireClaim({ workspaceId: room.workspaceId, pageId: room.pageId, actor: { ...sessionActor(room), label }, ttlSeconds: left }).catch(() => undefined);
    }
  } else {
    await dropClaim(room);
  }
  if (room.clients.size > 0) {
    // Somebody came in while that was being written, and has the page now.
    if (room.status === 'live') await holdClaim(room);
    return;
  }
  destroyRoom(room);
}

function requireClient(pageId: string, clientId: string, userId: string): { room: Room; client: RoomClient } {
  const room = rooms().get(pageId);
  const client = room?.clients.get(clientId);
  // One answer for "no such room", "no such client" and "not your client".
  if (!room || !client || client.user.id !== userId) {
    throw new PageServiceError('not_found', 'Not connected to this editing session', {
      reason: 'not_joined',
    });
  }
  return { room, client };
}

/* ------------------------------------------------------------------ */
/* Updates                                                             */
/* ------------------------------------------------------------------ */

export interface UpdateInput {
  pageId: string;
  clientId: string;
  userId: string;
  update: string;
  /** True for the update that builds the document from the page. */
  seed?: boolean;
  /** With `seed`: the document is one the browser already had, with text no revision holds. */
  unsaved?: boolean;
}

/** Applies a browser's document update and passes it on to everybody else. */
export async function applyRoomUpdate(input: UpdateInput): Promise<void> {
  const { room, client } = requireClient(input.pageId, input.clientId, input.userId);
  const update = fromBase64(input.update, MAX_UPDATE_BYTES);

  if (input.seed) {
    // Building the document twice would double the page. Only the client that
    // was asked may seed, and only while nothing has.
    if (room.seeded || room.seeder !== client.id) return;
  } else if (!room.seeded) {
    throw new PageServiceError('conflict', 'The session has no document yet', { reason: 'not_seeded' });
  }

  if (room.status !== 'live' && !(await resumeRoom(input.pageId, input.clientId, input.userId))) {
    throw new PageServiceError('conflict', 'The page is held by somebody else; this session is paused', {
      reason: 'paused',
      held_by: room.heldBy,
    });
  }

  // Checked before the update is applied: a CRDT cannot take an update back.
  if (room.receivedBytes + update.byteLength > MAX_STATE_BYTES) {
    throw new PageServiceError(
      'validation',
      'This editing session has grown too large. Save, close the editor and open it again.',
      { reason: 'session_too_large' },
    );
  }
  try {
    Y.applyUpdate(room.doc, update, client.id);
  } catch {
    throw new PageServiceError('validation', 'The update could not be applied');
  }
  room.receivedBytes += update.byteLength;

  if (input.seed) {
    room.seeded = true;
    room.seeder = null;
  }
  if (!input.seed || input.unsaved) {
    room.dirty = true;
    room.writers.delete(client.user.id);
    room.writers.set(client.user.id, client.user);
    room.lastEditAt = Date.now();
    schedulePersist(room);
  }
  broadcast(room, { event: 'update', data: { update: input.update, from: client.id } }, client.id);
}

/**
 * Keeps what a browser typed into a document that is no longer the session's:
 * it came back to a page that was written, or to a session begun again, while
 * it was away. Shown above the editor like any other unsaved text.
 */
export async function asideFromClient(input: Omit<UpdateInput, 'seed'> & { version: number }): Promise<string> {
  const { room } = requireClient(input.pageId, input.clientId, input.userId);
  return keepAside({
    pageId: room.pageId,
    workspaceId: room.workspaceId,
    baseVersion: input.version,
    state: fromBase64(input.update, MAX_STATE_BYTES),
    typedAt: new Date(),
  });
}

/** The Yjs client ids an awareness update speaks for. */
function awarenessClientIds(update: Uint8Array): number[] {
  const decoder = decoding.createDecoder(update);
  const count = decoding.readVarUint(decoder);
  const ids: number[] = [];
  for (let index = 0; index < count; index += 1) {
    ids.push(decoding.readVarUint(decoder));
    decoding.readVarUint(decoder); // clock
    decoding.readVarString(decoder); // state
  }
  return ids;
}

/** Relays a cursor. A browser may speak for its own cursor and nobody else's. */
export function applyRoomAwareness(input: Omit<UpdateInput, 'seed'>): void {
  const { room, client } = requireClient(input.pageId, input.clientId, input.userId);
  const update = fromBase64(input.update, 64 * 1024);
  let ids: number[];
  try {
    ids = awarenessClientIds(update);
  } catch {
    throw new PageServiceError('validation', 'The awareness update could not be read');
  }
  if (ids.some((id) => id !== client.yClientId)) {
    throw new PageServiceError('forbidden', 'A client may only report its own cursor');
  }
  applyAwarenessUpdate(room.awareness, update, client.id);
}

/** Takes the claim back for a paused room. False when somebody else holds the page. */
export async function resumeRoom(pageId: string, clientId: string, userId: string): Promise<boolean> {
  const { room } = requireClient(pageId, clientId, userId);
  if (room.status === 'live') return true;
  const live = await holdClaim(room);
  if (!rooms().has(pageId)) return false;
  room.lastEditAt = Date.now();
  broadcast(room, statusEvent(room));
  return live;
}

/* ------------------------------------------------------------------ */
/* Saving                                                              */
/* ------------------------------------------------------------------ */

export interface SaveInput {
  workspaceId: string;
  pageId: string;
  clientId: string;
  user: RoomUser;
  /** The Markdown the saving browser serialised the shared document to. */
  body: string;
  /**
   * A Yjs snapshot of the saving browser's document when it serialised: what it
   * had and what was deleted from it. What the room has beyond it was typed by somebody else in the meantime and is
   * not in `body`, so the room stays unsaved.
   */
  stateVector: string;
  title?: string;
  summary?: string | null;
  note?: string | null;
  /** The rest of the page form, passed through to the write unchanged. */
  kind?: PageRecord['kind'];
  parentId?: string | null;
  path?: string;
}

export interface SaveResult {
  page: PageRecord;
  /** False when the page already had exactly this content and nothing was written. */
  written: boolean;
}

/**
 * Writes the session's text to the page, as a revision by whoever saved.
 *
 * Two people can publish the same text at the same moment; a save that would
 * change nothing writes nothing, or the history would fill with identical
 * revisions.
 */
export async function saveRoom(input: SaveInput): Promise<SaveResult> {
  const { room } = requireClient(input.pageId, input.clientId, input.user.id);
  const saved = room.saving.then(() => saveNow(input));
  room.saving = saved.then(
    () => undefined,
    () => undefined,
  );
  return saved;
}

async function saveNow(input: SaveInput): Promise<SaveResult> {
  const { room } = requireClient(input.pageId, input.clientId, input.user.id);
  if (room.status !== 'live' || !room.claim) {
    if (!(await resumeRoom(input.pageId, input.clientId, input.user.id)) || !room.claim) {
      throw new PageServiceError('conflict', 'The page is held by somebody else; this session is paused', {
        reason: 'paused',
        held_by: room.heldBy,
      });
    }
  }

  const vector = fromBase64(input.stateVector, MAX_UPDATE_BYTES);
  let covered = false;
  try {
    covered = Y.snapshotContainsUpdate(Y.decodeSnapshot(vector), Y.encodeStateAsUpdate(room.doc));
  } catch {
    // A tab opened before an upgrade says it another way. Its text is saved; the
    // session stays unsaved until somebody saves it from a tab of this version.
  }

  const current = await requirePage(input.workspaceId, input.pageId);
  const unchanged =
    computeContentHash(input.body) === current.contentHash &&
    (input.title === undefined || input.title === current.title) &&
    (input.summary === undefined || (input.summary ?? null) === current.summary) &&
    (input.kind === undefined || input.kind === current.kind) &&
    (input.parentId === undefined || (input.parentId ?? null) === current.parentId) &&
    // The form always carries the page's segment; only a different one is a move.
    (input.path === undefined || input.path === '' || input.path === lastSegment(current.path));
  if (unchanged) {
    if (covered) {
      room.dirty = false;
      await forgetPersisted(room.pageId).catch(() => undefined);
    }
    broadcast(room, savedEvent(room, input.user));
    return { page: current, written: false };
  }

  const author = input.user;
  const write = (claimId: string) => updatePage({
    workspaceId: input.workspaceId,
    pageId: input.pageId,
    actor: { type: 'user', id: author.id },
    origin: 'editor',
    note: input.note,
    contributors: [...room.writers.keys()].filter((id) => id !== author.id),
    claimActor: { type: 'user', id: sessionActor(room).id },
    body: input.body,
    title: input.title,
    summary: input.summary,
    kind: input.kind,
    // An address alone would be read as a whole path, at the top of the space.
    parentId: input.parentId === undefined && input.path ? current.parentId : input.parentId,
    path: input.path === '' ? undefined : input.path,
    claimId,
    baseContentHash: room.base.contentHash,
  });
  const page = await write(room.claim.id).catch(async (error: unknown) => {
    if (!isPageServiceError(error) || error.details?.['reason'] !== 'claim_ended') throw error;
    // An administrator released it, or it ran out. Taken again if the page is
    // free and still the one being edited; otherwise the answer says which.
    if ((await holdClaim(room)) && room.claim) return write(room.claim.id);
    if (!rooms().has(room.pageId)) {
      throw new PageServiceError('stale_base', 'The page was changed while nobody held it');
    }
    broadcast(room, statusEvent(room));
    throw new PageServiceError('conflict', 'The page is held by somebody else; this session is paused', {
      reason: 'paused',
      held_by: room.heldBy,
    });
  });

  room.base = baseOf(page);
  room.claim = { ...room.claim, baseContentHash: page.contentHash };
  room.lastEditAt = Date.now();
  if (covered) {
    room.dirty = false;
    room.writers.clear();
    await forgetPersisted(room.pageId).catch(() => undefined);
  } else {
    // The stored state was against the old version; re-write it against this one.
    await persist(room).catch(() => undefined);
  }

  await recordAudit({
    workspaceId: input.workspaceId,
    actorType: 'user',
    actorId: author.id,
    action: 'collab.saved',
    target: page.id,
    metadata: {
      result: 'saved',
      version: page.version,
      participants: [...new Set([...room.clients.values()].map((client) => client.user.id))],
    },
  }).catch(() => undefined);

  broadcast(room, savedEvent(room, author));
  return { page, written: true };
}

/* ------------------------------------------------------------------ */
/* For tests and for the page view                                     */
/* ------------------------------------------------------------------ */

/** Who is editing a page right now; empty when nobody is. */
export function roomParticipants(pageId: string): Participant[] {
  const room = rooms().get(pageId);
  return room ? participantsOf(room) : [];
}

/**
 * Ends every live session in a space, keeping what was typed.
 *
 * Called when who may see the space changes. A stream that is already open was
 * authorised when it was opened, and would go on delivering a restricted
 * space's edits to somebody who has just been removed from it. Rather than work
 * out who may stay, everybody is disconnected: a browser reconnects by itself
 * and is authorised again — as a member, into the same document, or not at all.
 */
export async function closeRoomsInSpace(spaceId: string): Promise<number> {
  const affected = [...rooms().values()].filter((room) => room.spaceId === spaceId);
  for (const room of affected) {
    await persist(room).catch((error: unknown) => console.error('[collab] persist failed', error));
    const clients = [...room.clients.values()];
    // The room is gone before the streams are, so that their closing finds
    // nothing to leave and the claim is not released under whoever comes back.
    destroyRoom(room);
    for (const client of clients) client.close();
  }
  return affected.length;
}

/**
 * Ends one person's part in every live session of a workspace, or of all of them
 * for `null`, after what they
 * may do there has narrowed. Their browser reconnects and is authorised again,
 * which is where somebody who may no longer write is turned away.
 *
 * With `forGood` nobody is expected back: a page they were alone on is given
 * back at once, rather than being held in their name until the lease runs out.
 */
export async function disconnectUser(workspaceId: string | null, userId: string, forGood = false): Promise<void> {
  for (const room of [...rooms().values()]) {
    if (workspaceId !== null && room.workspaceId !== workspaceId) continue;
    for (const client of [...room.clients.values()]) {
      if (client.user.id !== userId) continue;
      await leaveRoom(room.pageId, client.id);
      client.close();
      if (forGood && room.clients.size === 0) await dropClaim(room);
    }
  }
}

/**
 * Ends the sessions of particular pages, keeping what was typed — for pages
 * that have gone to another space. A room remembers the space it was opened in
 * and the people it let in there; both are out of date once the page has moved,
 * and everybody is authorised again when their browser reconnects.
 */
export async function closeRoomsForPages(pageIds: readonly string[]): Promise<number> {
  const wanted = new Set(pageIds);
  const affected = [...rooms().values()].filter((room) => wanted.has(room.pageId));
  for (const room of affected) {
    await persist(room).catch((error: unknown) => console.error('[collab] persist failed', error));
    const clients = [...room.clients.values()];
    destroyRoom(room);
    for (const client of clients) client.close();
  }
  return affected.length;
}

/** Closes every room without saving anything. Tests use it; nothing in the application does. */
export async function closeAllRooms(): Promise<void> {
  for (const room of [...rooms().values()]) {
    await dropClaim(room);
    destroyRoom(room);
  }
}

/** Moves a room's idle clock the way time would, then runs one turn of it. Tests only. */
export async function ageRoomForTests(pageId: string, ms: number): Promise<void> {
  const room = rooms().get(pageId);
  if (!room) return;
  room.lastEditAt -= ms;
  await renewRoom(room);
}

/** Writes a room's unsaved state now instead of after the debounce. Tests only. */
export async function flushRoomForTests(pageId: string): Promise<void> {
  const room = rooms().get(pageId);
  if (room) await persist(room);
}
