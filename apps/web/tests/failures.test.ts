import { afterEach, describe, expect, it } from 'vitest';

import { listFailures, noteFailure, watchFailures } from '@/lib/failures';

afterEach(() => {
  globalThis.__clewwikiFailures = undefined;
});

describe('failures kept for the status screen', () => {
  it('keeps the line, never the error that follows it', () => {
    const written: unknown[][] = [];
    const target = { error: (...args: unknown[]) => void written.push(args) };
    watchFailures(target);
    watchFailures(target);
    target.error('[mail] a message could not be sent', new Error('smtp://user:secret@host'));
    target.error('something a library printed');

    expect(written).toHaveLength(2);
    expect(listFailures()).toMatchObject([{ area: 'mail', text: 'a message could not be sent', count: 1 }]);
    expect(JSON.stringify(listFailures())).not.toContain('secret');
  });

  it('counts a repeat and forgets the oldest', () => {
    noteFailure('[claims] sweep failed');
    noteFailure('[claims] sweep failed');
    expect(listFailures()).toMatchObject([{ count: 2 }]);
    for (let index = 0; index < 80; index += 1) noteFailure(`[api] failure ${index}`);
    expect(listFailures()).toHaveLength(50);
    expect(listFailures()[0]!.text).toBe('failure 79');
  });
});
