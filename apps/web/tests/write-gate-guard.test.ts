import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * Who may change what is decided at the door of a REST handler: a request for a
 * writing scope is handed an identity that sees only the spaces it may write
 * to. A handler that changes something but asks for a reading scope, or for
 * none, walks around that. Every one that does is named here with the reason,
 * and a new one fails this test until somebody has thought about it.
 */

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'app', 'api', 'v1');

function routesUnder(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const full = path.join(directory, name);
    if (statSync(full).isDirectory()) return routesUnder(full);
    return name === 'route.ts' ? [full] : [];
  });
}

interface Mutation {
  name: string;
  source: string;
}

const mutations: Mutation[] = routesUnder(root).flatMap((file) => {
  const source = readFileSync(file, 'utf8');
  const route = path.relative(root, path.dirname(file));
  return ['POST', 'PUT', 'PATCH', 'DELETE'].flatMap((method) => {
    const start = source.indexOf(`export async function ${method}(`);
    if (start === -1) return [];
    const next = source.indexOf('\nexport async function ', start + 1);
    return [{ name: `${method} ${route}`, source: source.slice(start, next === -1 ? undefined : next) }];
  });
});

/** The gates that answer "may this caller write here?". */
const GATES =
  /authorizePagesRequest\(\s*request,\s*(WRITE_SCOPES|DELETE_SCOPES)|authorizeCommentRequest\(|authorizeImportRequest\(|isSpaceManager\(|isWorkspaceAdmin\(|mayRestore\(|refuseSpaceCreation\(|await gate\(request/;

/** The checks that answer "and is the thing being changed in such a space?". */
const SPACE_CHECKS =
  /requireSpace\(|resolveSpaceParam\(|canSeeSpace\(|canView\(|mayReadFile\(|mayRead\(|mayDelete\w*\(|visibleStream\(|spaceFromRoute\(|findPage\(|resolveWatchTarget\(|await gate\(request/;

const OPEN_TO_READERS: Record<string, string> = {
  'POST inbox/read': "marking one's own inbox read",
  'POST watches': 'following a page one can read',
  'DELETE watches': 'no longer following it',
  'POST presence': 'saying that one is reading a page',
};

const WITHOUT_A_SPACE: Record<string, string> = {
  'POST inbox/read': "one's own inbox",
  'POST spaces': 'the space does not exist yet',
  'POST sheets/convert': 'turns a spreadsheet into text and stores nothing',
  'PUT sheets/convert': 'the same, for a file',
  'POST trackers/markdown': 'turns an issue into text and stores nothing',
};

describe('REST handlers that change something', () => {
  it('has something to check', () => {
    expect(mutations.length).toBeGreaterThan(40);
  });

  it('all ask whether the caller may write there', () => {
    const ungated = mutations.filter((mutation) => !GATES.test(mutation.source)).map((mutation) => mutation.name);
    expect(ungated.sort()).toEqual(Object.keys(OPEN_TO_READERS).sort());
  });

  it('lets a role that only comments through where something is said, and nowhere else', () => {
    const open = mutations.filter((mutation) => /authorizeCommentRequest\(/.test(mutation.source)).map((mutation) => mutation.name);
    expect(open.sort()).toEqual([
      'DELETE comments/[commentId]',
      'DELETE discussions/[id]',
      'PATCH comments/[commentId]',
      'POST comments/[commentId]/replies',
      'POST discussions/[id]/messages',
      'POST pages/[id]/comments',
      'POST spaces/[key]/discussions',
    ]);
  });

  it('all check the space of what they change', () => {
    const unchecked = mutations.filter((mutation) => !SPACE_CHECKS.test(mutation.source)).map((mutation) => mutation.name);
    expect(unchecked.sort()).toEqual(Object.keys(WITHOUT_A_SPACE).sort());
  });
});
