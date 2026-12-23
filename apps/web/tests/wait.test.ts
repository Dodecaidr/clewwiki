import { describe, expect, it, vi } from 'vitest';

import { waitUntil } from '@/lib/wait';

vi.mock('server-only', () => ({}));

const never = async (): Promise<boolean> => false;
const live = new AbortController().signal;

describe('waiting inside a request', () => {
  it('ends when the time is up', async () => {
    const from = Date.now();
    await waitUntil({ caller: 'a', seconds: 0.1, signal: live, ready: never, everyMs: 20 });
    expect(Date.now() - from).toBeGreaterThanOrEqual(95);
  });

  it('ends when the caller goes away', async () => {
    const gone = new AbortController();
    const from = Date.now();
    const waiting = waitUntil({ caller: 'a', seconds: 20, signal: gone.signal, ready: never });
    gone.abort();
    await waiting;
    expect(Date.now() - from).toBeLessThan(1_000);
  });

  it('gives a caller two waits, and frees them when they end or fail', async () => {
    const stop = new AbortController();
    const held = [1, 2].map(() => waitUntil({ caller: 'b', seconds: 20, signal: stop.signal, ready: never }));
    const ready = vi.fn(never);
    await waitUntil({ caller: 'b', seconds: 20, signal: live, ready });
    expect(ready).not.toHaveBeenCalled();
    stop.abort();
    await Promise.all(held);

    const broken = waitUntil({ caller: 'b', seconds: 1, signal: live, ready: () => Promise.reject(new Error('no database')) });
    await expect(broken).rejects.toThrow('no database');
    ready.mockResolvedValue(true);
    await waitUntil({ caller: 'b', seconds: 1, signal: live, ready });
    expect(ready).toHaveBeenCalledOnce();
  });
});
