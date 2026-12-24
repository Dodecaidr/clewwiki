import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, it } from 'vitest';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');

function filesUnder(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const full = path.join(directory, name);
    if (statSync(full).isDirectory()) return filesUnder(full);
    return /\.tsx?$/.test(name) ? [full] : [];
  });
}

/**
 * An organization may ask for a second step, and that is checked where a session
 * is read. A new place that reads one by itself has to check it too, or be
 * listed here with the reason it gives nothing of the organization away.
 */
const WITHOUT_THE_RULE = ['app/o/[slug]/route.ts', 'app/sso/page.tsx'];

it('checks the second step wherever a session is read', () => {
  const readers = filesUnder(root).filter((file) => /api\.getSession\(/.test(readFileSync(file, 'utf8')));
  const without = readers.filter((file) => !/\blacksTwoStep\(/.test(readFileSync(file, 'utf8')));
  expect(without.map((file) => path.relative(root, file)).sort()).toEqual(WITHOUT_THE_RULE);
});
