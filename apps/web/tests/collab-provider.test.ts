import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { SessionProvider, type SessionSnapshot } from '@/components/editor/collab/provider';

/** The browser's side of a session, with the stream and the requests played by hand. */
class FakeSource {
  static readonly CLOSED = 2;
  static last: FakeSource;
  readyState = 1;
  onerror: (() => void) | null = null;
  private readonly handlers = new Map<string, (event: { data: string }) => void>();
  constructor() {
    FakeSource.last = this;
  }
  addEventListener(name: string, handler: (event: { data: string }) => void): void {
    this.handlers.set(name, handler);
  }
  close(): void {
    this.readyState = FakeSource.CLOSED;
  }
  emit(name: string, data: unknown): void {
    this.handlers.get(name)?.({ data: JSON.stringify(data) });
  }
}

const base64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');

function documentWith(text: string): Uint8Array {
  const doc = new Y.Doc();
  doc.getText('body').insert(0, text);
  return Y.encodeStateAsUpdate(doc);
}

const hello = {
  client_id: 'c',
  base: { version: 1, content_hash: 'h', body: 'page', title: 'Page' },
  seeded: false,
  seed: false,
  state: null,
  awareness: null,
  unsaved: false,
  status: 'live',
  held_by: null,
  participants: [],
};

describe('joining a session whose document is still being built', () => {
  let sent: { kind: string; update?: string }[];
  let snapshot: SessionSnapshot | null;
  let provider: SessionProvider;
  let stale: number;
  let online: boolean;

  beforeEach(() => {
    vi.useFakeTimers();
    sent = [];
    snapshot = null;
    stale = 0;
    online = true;
    vi.stubGlobal('EventSource', FakeSource);
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      if (!online) throw new TypeError('Failed to fetch');
      const message = JSON.parse(init.body) as { kind: string };
      sent.push(message);
      return new Response(message.kind === 'resume' ? '{"status":"paused"}' : '{}', { status: 200 });
    });
    provider = new SessionProvider({
      pageId: 'p',
      buildInitialState: () => documentWith('built here'),
      onChange: (next) => {
        snapshot = next;
      },
      onStale: () => {
        stale += 1;
      },
    });
  });

  afterEach(() => {
    provider.destroy();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('is ready once the other browser’s document arrives', async () => {
    FakeSource.last.emit('hello', hello);
    expect(snapshot?.ready).toBe(false);

    FakeSource.last.emit('update', { update: base64(documentWith('from the first')), from: 'other' });
    expect(snapshot?.ready).toBe(true);
    expect(provider.doc.getText('body').toString()).toBe('from the first');

    await vi.advanceTimersByTimeAsync(500);
    expect(sent.filter((message) => message.kind !== 'awareness')).toEqual([]);
  });

  it('sends what was typed here while the server had no document', async () => {
    const shared = documentWith('shared');
    FakeSource.last.emit('hello', { ...hello, seeded: true, state: base64(shared) });
    // The server restarted: the stream is greeted again, by an empty room.
    FakeSource.last.emit('hello', hello);
    provider.doc.getText('body').insert(6, ' and mine');
    await vi.advanceTimersByTimeAsync(500);
    expect(sent.some((message) => message.kind === 'update')).toBe(false);

    FakeSource.last.emit('update', { update: base64(shared), from: 'other' });
    await vi.advanceTimersByTimeAsync(500);

    const server = new Y.Doc();
    Y.applyUpdate(server, shared);
    for (const message of sent) {
      if (message.kind === 'update') Y.applyUpdate(server, Buffer.from(message.update!, 'base64'));
    }
    expect(server.getText('body').toString()).toBe('shared and mine');
  });

  const written = { ...hello, seed: true, base: { ...hello.base, version: 2, content_hash: 'h2', body: 'newer' } };

  it('does not offer its document for a page that was written while it was away', async () => {
    FakeSource.last.emit('hello', { ...hello, seed: true });
    await vi.advanceTimersByTimeAsync(10);
    sent = [];
    FakeSource.last.emit('hello', written);
    await vi.advanceTimersByTimeAsync(500);
    expect(stale).toBe(1);
    expect(sent.filter((message) => message.kind !== 'awareness')).toEqual([]);
  });

  it('does not merge with a session begun again without it', async () => {
    FakeSource.last.emit('hello', { ...hello, seed: true });
    await vi.advanceTimersByTimeAsync(10);
    sent = [];
    FakeSource.last.emit('hello', { ...hello, seeded: true, state: base64(documentWith('built here')) });
    await vi.advanceTimersByTimeAsync(500);
    expect(stale).toBe(1);
    expect(provider.doc.getText('body').toString()).toBe('built here');
    expect(sent.filter((message) => message.kind !== 'awareness')).toEqual([]);
  });

  it('waits for a page somebody else holds, and leaves alone one given back by a tab nobody types in', async () => {
    const asked = () => sent.filter((message) => message.kind === 'resume').length;
    FakeSource.last.emit('hello', { ...hello, seeded: true, state: base64(documentWith('page')), status: 'paused', held_by: 'an agent' });
    await vi.advanceTimersByTimeAsync(16_000);
    expect(asked()).toBe(1);
    FakeSource.last.emit('status', { status: 'paused', held_by: null });
    expect(asked()).toBe(2);
    FakeSource.last.emit('status', { status: 'live', held_by: null });

    FakeSource.last.emit('status', { status: 'paused', held_by: null });
    FakeSource.last.emit('status', { status: 'paused', held_by: 'an agent' });
    await vi.advanceTimersByTimeAsync(60_000);
    FakeSource.last.emit('status', { status: 'paused', held_by: null });
    expect(asked()).toBe(2);
    expect(snapshot).toMatchObject({ status: 'paused', heldBy: null });
  });

  it('hands over what was typed in it before it goes', async () => {
    FakeSource.last.emit('hello', { ...hello, seed: true });
    await vi.advanceTimersByTimeAsync(10);
    provider.doc.getText('body').insert(0, 'mine, ');
    await vi.advanceTimersByTimeAsync(500);
    sent = [];
    FakeSource.last.emit('hello', written);
    await vi.advanceTimersByTimeAsync(500);
    expect(stale).toBe(0);
    expect(snapshot?.status).toBe('reset');
    const [aside] = sent.filter((message) => message.kind !== 'awareness');
    expect(aside).toMatchObject({ kind: 'aside', version: 1 });
    const kept = new Y.Doc();
    Y.applyUpdate(kept, Buffer.from(aside!.update!, 'base64'));
    expect(kept.getText('body').toString()).toBe('mine, built here');
  });

  it('does not take somebody else’s save for its own text, which never left', async () => {
    const page = documentWith('page');
    FakeSource.last.emit('hello', { ...hello, seeded: true, state: base64(page) });
    online = false;
    provider.doc.getText('body').insert(0, 'mine ');
    await vi.advanceTimersByTimeAsync(200);
    FakeSource.last.emit('saved', { version: 2, content_hash: 'h2', body: 'page', title: 'Page', unsaved: false, by: { name: 'Dana' } });
    expect(snapshot?.unsaved).toBe(true);

    online = true;
    FakeSource.last.emit('hello', {
      ...hello,
      base: { version: 3, content_hash: 'h3', body: 'other', title: 'Page' },
      seeded: true,
      state: base64(documentWith('other')),
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(sent.some((message) => message.kind === 'aside')).toBe(true);
    expect(snapshot?.status).toBe('reset');
  });

  it('says that a request did not get through, and sends it again', async () => {
    FakeSource.last.emit('hello', { ...hello, seed: true });
    await vi.advanceTimersByTimeAsync(10);
    online = false;
    provider.doc.getText('body').insert(0, 'mine, ');
    expect(await provider.drain()).toBe(false);
    expect(snapshot?.status).toBe('offline');
    online = true;
    sent = [];
    await vi.advanceTimersByTimeAsync(3_100);
    expect(sent.map((message) => message.kind)).toContain('update');
    expect(snapshot?.status).toBe('live');
  });

  it('sends what has not left yet when the tab goes, and says so when the server refuses it for good', async () => {
    FakeSource.last.emit('hello', { ...hello, seed: true });
    await vi.advanceTimersByTimeAsync(10);
    sent = [];
    provider.doc.getText('body').insert(0, 'mine, ');
    window.dispatchEvent(new Event('pagehide'));
    expect(sent.map((message) => message.kind)).toEqual(['update']);

    vi.stubGlobal('fetch', async () => new Response('{}', { status: 400 }));
    await vi.advanceTimersByTimeAsync(200);
    expect(snapshot).toMatchObject({ refused: true, sent: false, status: 'live' });
  });

  it('goes on with its own text when the server will not keep a copy', async () => {
    FakeSource.last.emit('hello', { ...hello, seed: true });
    await vi.advanceTimersByTimeAsync(10);
    provider.doc.getText('body').insert(0, 'mine, ');
    await vi.advanceTimersByTimeAsync(200);
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 409 }));
    FakeSource.last.emit('hello', written);
    await vi.advanceTimersByTimeAsync(200);
    expect(snapshot).toMatchObject({ status: 'reset', ended: { reason: 'page_changed', textId: null } });
  });

  it('asks again when a proxy refused the stream', async () => {
    FakeSource.last.emit('hello', { ...hello, seed: true });
    const first = FakeSource.last;
    first.readyState = FakeSource.CLOSED;
    first.onerror?.();
    expect(snapshot?.status).toBe('offline');
    await vi.advanceTimersByTimeAsync(5_100);
    expect(FakeSource.last).not.toBe(first);
  });
});
