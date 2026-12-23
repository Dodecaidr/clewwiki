import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { qrModules, qrPath } from '@/lib/qr';

/**
 * The digests are of codes that an independent reader decoded back to these
 * texts, so a change in the drawing has to be read again before they move.
 */
describe('QR codes', () => {
  const digest = (text: string): string =>
    createHash('sha256')
      .update(qrModules(text).map((row) => row.map(Number).join('')).join('\n'))
      .digest('hex');

  it('draws what a reader has read back', () => {
    expect(digest('clewwiki')).toBe('8879b1a6862feec58e94ea5829ab2acb4af3f5307d5d1ad4e7c0d2c566d53dfe');
    expect(digest('Привет, мир')).toBe('acd46e95a1980a75c4746886e148d8084e1b83938398ad98238c4eadef962d49');
    expect(
      digest('otpauth://totp/clewwiki:someone%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=clewwiki&digits=6&period=30&x='),
    ).toBe('72b554e989f3547c96ec5276a2819a9dc2875f7cf74cbfe36c104d67072234e8');
  });

  it('leaves the quiet zone, and refuses what does not fit', () => {
    const { size, path } = qrPath('clewwiki');
    expect(size).toBe(29);
    expect(path.startsWith('M4,4h1v1h-1z')).toBe(true);
    expect(() => qrModules('x'.repeat(700))).toThrow(/too long/);
  });
});
