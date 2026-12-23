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

  beforeEach(() => {
    vi.useFakeTimers();
    sent = [];
    snapshot = null;
    vi.stubGlobal('EventSource', FakeSource);
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      sent.push(JSON.parse(init.body) as { kind: string });
      return new Response('{}', { status: 200 });
    });
    provider = new SessionProvider({
      pageId: 'p',
      buildInitialState: () => documentWith('built here'),
      onChange: (next) => {
        snapshot = next;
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
});
