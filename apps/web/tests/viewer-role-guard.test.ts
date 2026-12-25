import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * A viewer reads and does not write. Over REST that is one decision, made in
 * `requireScopes`. In server actions it is a convention — ask for the session
 * with `getWriterSession` — and a convention that decides who may change a page
 * is worth a test that fails when a new action forgets it.
 */

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'app');

function filesUnder(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const full = path.join(directory, name);
    if (statSync(full).isDirectory()) return filesUnder(full);
    return /\.tsx?$/.test(name) ? [full] : [];
  });
}

const actionFiles = filesUnder(root).filter((file) => /^'use server';/.test(readFileSync(file, 'utf8')));
const relative = (file: string): string => path.relative(root, file);

/**
 * Actions a viewer is meant to reach, and why. Everything else must not see a
 * viewer's session at all.
 */
const OPEN_TO_VIEWERS: Record<string, string> = {
  'actions.ts': 'signing out',
  'login/actions.ts': 'signing in: there is no session yet',
  'setup/actions.ts': 'first-run setup: there is no account yet',
  'join/[token]/actions.ts': 'accepting an invitation: there is no session yet',
  'forgot/actions.ts': 'asking for a reset link: there is no session',
  'reset/[token]/actions.ts': 'using a reset link: there is no session',
  'inbox/actions.ts': "marking one's own inbox read",
  'confirm/[token]/actions.ts': "one's own address, from the link sent to it",
  'settings/account/actions.ts': "one's own name and password",
  'settings/members/actions.ts': 'administrators only, checked by role in every action',
  'settings/members/roles/actions.ts': 'administrators only, checked by role in every action',
  'tokens/actions.ts': 'administrators only, checked by role in every action',
  'settings/members/access-actions.ts': 'administrators only, checked by role in every action',
  'settings/trackers/actions.ts': 'administrators only, checked by role in every action',
  'orgs/actions.ts': "switching among one's own organizations; creating one is for instance administrators",
  'o/[slug]/register/actions.ts': 'asking to join: there is no membership yet',
};

describe('server actions and the viewer role', () => {
  it('has something to check', () => {
    expect(actionFiles.length).toBeGreaterThanOrEqual(15);
  });

  it('never hands a content-changing action a viewer session', () => {
    const offenders = actionFiles
      .filter((file) => !(relative(file) in OPEN_TO_VIEWERS))
      .filter((file) => /\bgetSessionContext\b/.test(readFileSync(file, 'utf8')))
      .map(relative);
    expect(offenders).toEqual([]);
  });

  it('asks for a writer wherever it asks for anybody', () => {
    const silent = actionFiles
      .filter((file) => !(relative(file) in OPEN_TO_VIEWERS))
      .filter((file) => !/\bget(Writer|Commenter)Session\b/.test(readFileSync(file, 'utf8')))
      .map(relative);
    expect(silent).toEqual([]);
  });

  it('lets a viewer who may comment reach comments and threads, and nothing else', () => {
    const open = actionFiles.flatMap((file) =>
      readFileSync(file, 'utf8')
        .split(/(?=export async function )/)
        .filter((part) => /\bgetCommenterSession\(\)/.test(part))
        .map((part) => `${relative(file)} ${/export async function (\w+)/.exec(part)?.[1]}`),
    );
    expect(open.sort()).toEqual([
      'spaces/comment-actions.ts deleteCommentAction',
      'spaces/comment-actions.ts openCommentAction',
      'spaces/comment-actions.ts replyCommentAction',
      'spaces/comment-actions.ts resolveCommentAction',
      'spaces/discussion-actions.ts deleteDiscussionAction',
      'spaces/discussion-actions.ts openDiscussionAction',
      'spaces/discussion-actions.ts postDiscussionMessageAction',
    ]);
  });

  it('asks whether the person may delete wherever an action deletes content', () => {
    for (const [name, actions] of Object.entries({
      'pages/actions.ts': ['deletePageAction', 'movePageAction'],
      'pages/image-actions.ts': ['deleteImageAction'],
      'spaces/skill-actions.ts': ['deleteSkillAction'],
    })) {
      const parts = readFileSync(path.join(root, name), 'utf8').split(/(?=export async function )/);
      for (const action of actions) {
        const body = parts.find((part) => part.startsWith(`export async function ${action}(`)) ?? '';
        expect(body, action).toMatch(/\bmayDelete\(session\)/);
      }
    }
  });

  it('keeps the exceptions honest: the administrator-only ones check the role', () => {
    for (const name of [
      'settings/members/actions.ts',
      'settings/members/access-actions.ts',
      'settings/members/roles/actions.ts',
      'settings/trackers/actions.ts',
      'tokens/actions.ts',
    ]) {
      const source = readFileSync(path.join(root, name), 'utf8');
      const actions = source.match(/export async function \w+Action\b/g) ?? [];
      const checks = source.match(/role !== 'admin'|role === 'admin'|requireAdmin\(\)/g) ?? [];
      expect(checks.length, name).toBeGreaterThanOrEqual(actions.length);
    }
  });

  it('lists no exception that no longer exists', () => {
    const known = new Set(actionFiles.map(relative));
    expect(Object.keys(OPEN_TO_VIEWERS).filter((name) => !known.has(name))).toEqual([]);
  });
});
