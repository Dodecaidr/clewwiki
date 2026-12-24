import { describe, expect, it } from 'vitest';

import { passwordSignInAllowed } from '@/lib/password-sign-in';

describe('PASSWORD_SIGN_IN', () => {
  it('is on unless switched off beside single sign-on', () => {
    expect(passwordSignInAllowed({})).toBe(true);
    expect(passwordSignInAllowed({ PASSWORD_SIGN_IN: 'on' })).toBe(true);
    expect(passwordSignInAllowed({ PASSWORD_SIGN_IN: ' OFF ', OIDC_ISSUER: 'https://id.example.com' })).toBe(false);
  });

  it('refuses what would lock everybody out, and what it does not understand', () => {
    expect(() => passwordSignInAllowed({ PASSWORD_SIGN_IN: 'off' })).toThrow('single sign-on');
    expect(() => passwordSignInAllowed({ PASSWORD_SIGN_IN: 'no' })).toThrow('on or off');
  });
});
