import { describe, expect, it } from 'vitest';

import { loginHrefFor, safeNext } from '../src/lib/login-return';

describe('safeNext', () => {
  it('keeps a path on this site, query included', () => {
    expect(safeNext('/spaces/DEMO/pages/1?tab=files')).toBe('/spaces/DEMO/pages/1?tab=files');
  });

  it.each(['https://example.com', '//example.com', '/\\example.com', '/\t/example.com', 'spaces', '', null, `/${'a'.repeat(600)}`])(
    'falls back to the home page for %j',
    (value) => expect(safeNext(value)).toBe('/'),
  );
});

describe('loginHrefFor', () => {
  it('remembers the page asked for', () => {
    expect(loginHrefFor('/search?q=a&b=c')).toBe('/login?next=%2Fsearch%3Fq%3Da%26b%3Dc');
  });

  it.each([null, '/', '/login', '/login?next=%2Fx', '//example.com'])('is the plain page for %j', (path) =>
    expect(loginHrefFor(path)).toBe('/login'),
  );
});
