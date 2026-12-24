import { describe, expect, it } from 'vitest';

import { readLinkInput } from '@/components/editor/commands';

describe('readLinkInput', () => {
  it.each([
    ['https://example.com/a', 'address'],
    ['mailto:a@example.com', 'address'],
    ['/spaces/API', 'address'],
    ['#section', 'address'],
    ['javascript:alert(1)', 'address'],
    ['Release process', 'words'],
    ['API: overview', 'words'],
    ['Порядок выпуска', 'words'],
    ['version 1.10', 'words'],
    ['v1.10', 'words'],
    ['next.js', 'either'],
    ['example.com/docs', 'either'],
  ])('reads %s as %s', (value, expected) => {
    expect(readLinkInput(value)).toBe(expected);
  });
});
