import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as DrizzleOrm from 'drizzle-orm';
import type * as ClewwikiDb from '@clewwiki/db';
import type { Database } from '@clewwiki/db';

import { databaseUrl, prepareTestDatabase } from './helpers/database';
import { createTestAccount } from './helpers/session';
import type { TestAccount } from './helpers/session';

import type * as Development from '@/lib/development/service';
import type * as Discussions from '@/lib/discussions/service';

/**
 * Development against a real repository: branches become streams, a merge is
 * seen as one, branches merged long ago are history, a release refuses to ship
 * while one of its streams is not merged, and a stream's problem is decided
 * into the stream's documentation.
 */

const probe = await prepareTestDatabase();
if (!probe.reachable) console.warn(`[integration] skipping development suite: ${probe.reason}`);

process.env.DATABASE_URL = databaseUrl;
process.env.BETTER_AUTH_SECRET ??= 'integration-test-secret-value-not-used-in-production';
process.env.BETTER_AUTH_URL ??= 'http://localhost:3000';
process.env.ALLOW_FILE_REPOSITORIES = 'true';

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const scratch = mkdtempSync(path.join(tmpdir(), 'clewwiki-dev-'));
const origin = path.join(scratch, 'origin');
process.env.REPOS_DIR = path.join(scratch, 'mirrors');

function git(args: string[], env: Record<string, string> = {}): string {
  return execFileSync('git', args, {
    cwd: origin,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 't',
      GIT_AUTHOR_EMAIL: 't@example.test',
      GIT_COMMITTER_NAME: 't',
      GIT_COMMITTER_EMAIL: 't@example.test',
      GIT_CONFIG_GLOBAL: '/dev/null',
      ...env,
    },
  });
}

function commit(file: string, message: string, env: Record<string, string> = {}): void {
  writeFileSync(path.join(origin, file), `${message}\n`);
  git(['add', file]);
  git(['commit', '-q', '-m', message], env);
}

describe.skipIf(!probe.reachable)('development streams and releases', () => {
  let db: Database;
  let schema: typeof ClewwikiDb;
  let drizzle: typeof DrizzleOrm;
  let dev: typeof Development;
  let discussions: typeof Discussions;
  const tag = `dv-${randomUUID().slice(0, 8)}`;
  let workspaceId = '';
  let spaceId = '';
  let person: TestAccount;
  const actor = () => ({ type: 'user' as const, id: person.userId });

  beforeAll(async () => {
    execFileSync('mkdir', ['-p', origin]);
    git(['init', '-q', '-b', 'main']);
    commit('readme.md', 'start');
    // Merged a year ago: history, not work.
    const old = { GIT_COMMITTER_DATE: '2025-01-01T00:00:00Z', GIT_AUTHOR_DATE: '2025-01-01T00:00:00Z' };
    git(['checkout', '-q', '-b', 'old-fix']);
    commit('old.md', 'old fix', old);
    git(['checkout', '-q', 'main']);
    git(['merge', '-q', '--ff-only', 'old-fix']);
    // Merged recently, never announced.
    git(['checkout', '-q', '-b', 'hotfix/APP-7']);
    commit('hot.md', 'hotfix');
    git(['checkout', '-q', 'main']);
    git(['merge', '-q', '--no-ff', '-m', 'merge hotfix', 'hotfix/APP-7']);
    // In progress.
    git(['checkout', '-q', '-b', 'feature/APP-42-login']);
    commit('login.md', 'login one');
    commit('login2.md', 'login two');
    git(['checkout', '-q', 'main']);

    schema = await import('@clewwiki/db');
    drizzle = await import('drizzle-orm');
    db = schema.getDatabase();
    dev = await import('@/lib/development/service');
    discussions = await import('@/lib/discussions/service');
    const [workspace] = await db
      .insert(schema.workspaces)
      .values({
        name: `Dev ${tag}`,
        slug: `dev-${tag}`,
        settings: { trackers: [{ id: 'aaaaaaaaaaaa', kind: 'other', name: 'T', base_url: 'https://t.example', projects: ['APP'], url_template: 'https://t.example/{key}' }] },
      })
      .returning();
    workspaceId = workspace?.id ?? '';
    person = await createTestAccount({ db, schema, workspaceId, role: 'admin', tag });
    const [space] = await db
      .insert(schema.spaces)
      .values({
        workspaceId,
        key: `DV${tag.slice(3, 7).toUpperCase()}`,
        name: 'Dev',
        settings: { repository: { url: `file://${origin}`, default_ref: 'main' } },
      })
      .returning({ id: schema.spaces.id });
    spaceId = space?.id ?? '';
  });

  afterAll(async () => {
    rmSync(scratch, { recursive: true, force: true });
    if (!probe.reachable) return;
    if (workspaceId) await db.delete(schema.workspaces).where(drizzle.eq(schema.workspaces.id, workspaceId));
    await db.delete(schema.users).where(drizzle.eq(schema.users.id, person.userId));
    await schema.getDatabaseHandle().sql.end({ timeout: 5 });
  });

  it('turns branches into streams, leaving long-merged ones out as history', async () => {
    const result = await dev.syncStreams(workspaceId, spaceId, actor());
    expect(result.defaultBranch).toBe('main');
    expect(result.created.sort()).toEqual(['feature/APP-42-login', 'hotfix/APP-7']);
    expect(result.skippedHistory).toBe(1);

    const streams = await dev.listStreams(workspaceId, spaceId);
    const feature = streams.find((stream) => stream.ref === 'feature/APP-42-login');
    const hotfix = streams.find((stream) => stream.ref === 'hotfix/APP-7');
    expect(feature).toMatchObject({ state: 'active', branch: expect.objectContaining({ ahead: 2, behind: 0, merged: false, present: true }) });
    expect(hotfix).toMatchObject({ state: 'merged' });
    const [workspace] = await db.select().from(schema.workspaces).where(drizzle.eq(schema.workspaces.id, workspaceId));
    expect(feature && workspace ? dev.streamIssueKeys(feature, workspace) : []).toEqual(['APP-42']);

    // The thing nobody announced: merged, no release.
    const overview = dev.buildOverview(streams, []);
    expect(overview.mergedUnreleased.map((stream) => stream.ref)).toEqual(['hotfix/APP-7']);
    expect(overview.unplanned.map((stream) => stream.ref)).toEqual(['feature/APP-42-login']);
  });

  it('refuses to ship a release while a stream of it is not merged, and sees the merge on the next sync', async () => {
    const release = await dev.createRelease(workspaceId, spaceId, actor(), { name: '2.4.0', dueOn: '2026-11-01' });
    await expect(dev.createRelease(workspaceId, spaceId, actor(), { name: '2.4.0 ' })).rejects.toMatchObject({ code: 'conflict' });
    const streams = await dev.listStreams(workspaceId, spaceId);
    for (const stream of streams) await dev.updateStream(workspaceId, stream.id, actor(), { releaseId: release.id });

    await expect(dev.shipRelease(workspaceId, release.id, actor())).rejects.toMatchObject({
      code: 'conflict',
      details: { missing: ['feature/APP-42-login'] },
    });

    git(['merge', '-q', '--no-ff', '-m', 'merge login', 'feature/APP-42-login']);
    git(['branch', '-q', '-D', 'hotfix/APP-7']);
    const second = await dev.syncStreams(workspaceId, spaceId, actor());
    expect(second.merged).toEqual(['feature/APP-42-login']);
    expect(second.gone).toEqual(['hotfix/APP-7']);

    const shipped = await dev.shipRelease(workspaceId, release.id, actor());
    expect(shipped.release.state).toBe('shipped');
    expect(shipped.missing).toEqual([]);
    // Shipped once: a second time would move the date it went out.
    await expect(dev.shipRelease(workspaceId, release.id, actor(), { force: true })).rejects.toMatchObject({ code: 'conflict' });
  });

  it('keeps what went out, lets go of what did not, and can be put back', async () => {
    const release = await dev.createRelease(workspaceId, spaceId, actor(), { name: '3.0.0' });
    const next = await dev.createRelease(workspaceId, spaceId, actor(), { name: '3.1.0' });
    const done = await dev.createStream(workspaceId, spaceId, actor(), { title: 'Done', state: 'merged', releaseId: release.id });
    const late = await dev.createStream(workspaceId, spaceId, actor(), { title: 'Late', state: 'active', releaseId: release.id });
    const at = async (id: string) => (await dev.getStream(workspaceId, id))?.releaseId;

    await expect(
      dev.shipRelease(workspaceId, release.id, actor(), { force: true, carryTo: release.id }),
    ).rejects.toMatchObject({ code: 'validation' });
    const shipped = await dev.shipRelease(workspaceId, release.id, actor(), { force: true, reason: ' goes  next ', carryTo: next.id });
    expect(shipped.missing).toEqual(['Late']);
    expect(shipped.release).toMatchObject({ shippedBy: person.userId, shipReason: 'goes next' });
    expect(shipped.release.shippedItems?.map((item) => [item.title, item.included])).toEqual([['Done', true], ['Late', false]]);
    expect(await at(late.id)).toBe(next.id);

    // What went out is closed: nothing comes in, nothing is taken away, only the notes change.
    const closed = { code: 'conflict', details: { reason: 'release_shipped' } };
    await expect(dev.updateStream(workspaceId, done.id, actor(), { releaseId: null })).rejects.toMatchObject(closed);
    await expect(dev.updateStream(workspaceId, late.id, actor(), { releaseId: release.id })).rejects.toMatchObject(closed);
    await expect(dev.updateRelease(workspaceId, release.id, actor(), { name: '3.0.1' })).rejects.toMatchObject(closed);
    expect((await dev.updateRelease(workspaceId, release.id, actor(), { notes: 'Out.' })).notes).toBe('Out.');
    // The other fields of a stream that shipped are still editable from a form that sends its release along.
    expect((await dev.updateStream(workspaceId, done.id, actor(), { goal: 'x', releaseId: release.id })).goal).toBe('x');

    await expect(dev.reopenRelease(workspaceId, release.id, actor(), ' ')).rejects.toMatchObject({ details: { reason: 'reason_needed' } });
    const reopened = await dev.reopenRelease(workspaceId, release.id, actor(), 'wrong release');
    expect(reopened).toMatchObject({ state: 'planned', shippedAt: null, shippedItems: null, notes: 'Out.' });
    // Filed elsewhere since, so it stays there.
    expect(await at(late.id)).toBe(next.id);
    await dev.updateStream(workspaceId, late.id, actor(), { releaseId: release.id });
    await dev.shipRelease(workspaceId, release.id, actor(), { force: true });
    expect(await at(late.id)).toBeNull();
    await dev.reopenRelease(workspaceId, release.id, actor(), 'again');
    expect(await at(late.id)).toBe(release.id);

    // Cancelling loses no work: the streams are seen as having no release.
    const cancelled = await dev.cancelRelease(workspaceId, release.id, actor(), true);
    expect(cancelled.cancelledAt).not.toBeNull();
    expect([await at(done.id), await at(late.id)]).toEqual([null, null]);
    await expect(dev.updateStream(workspaceId, late.id, actor(), { releaseId: release.id })).rejects.toMatchObject({
      details: { reason: 'release_cancelled' },
    });
    await expect(dev.shipRelease(workspaceId, release.id, actor())).rejects.toMatchObject({ details: { reason: 'release_cancelled' } });
    expect((await dev.cancelRelease(workspaceId, release.id, actor(), false)).cancelledAt).toBeNull();
  });

  it('shows work an earlier version left in a shipped release', async () => {
    const release = await dev.createRelease(workspaceId, spaceId, actor(), { name: 'old-ship' });
    const stuck = await dev.createStream(workspaceId, spaceId, actor(), { title: 'Stuck', state: 'active', releaseId: release.id });
    await db.update(schema.devReleases).set({ state: 'shipped', shippedAt: new Date() }).where(drizzle.eq(schema.devReleases.id, release.id));
    const overview = dev.buildOverview(await dev.listStreams(workspaceId, spaceId), await dev.listReleases(workspaceId, spaceId));
    expect(overview.unplanned.map((stream) => stream.id)).toContain(stuck.id);
    expect((await dev.updateStream(workspaceId, stuck.id, actor(), { releaseId: null })).releaseId).toBeNull();
  });

  it('lets an agent write the notes of a release, and nothing else about it', async () => {
    const release = await dev.createRelease(workspaceId, spaceId, actor(), { name: 'agent-notes' });
    const { issueAgentToken } = await import('@/lib/agent-tokens');
    const { token } = await issueAgentToken({ workspaceId, name: 'writer', scopes: ['pages:read', 'pages:write'], createdBy: person.userId });
    const { PATCH } = await import('@/app/api/v1/releases/[id]/route');
    const send = (id: string, body: unknown) =>
      PATCH(
        new Request(`http://localhost:3000/api/v1/releases/${id}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        }),
        { params: Promise.resolve({ id }) },
      );
    const ok = await send(release.id, { notes: '- New sign-in' });
    expect(ok.status).toBe(200);
    expect((await ok.json()).release).toMatchObject({ notes: '- New sign-in', state: 'planned' });
    expect((await send(release.id, { due_on: '2027-01-01' })).status).toBe(403);
    expect((await send(randomUUID(), { notes: 'x' })).status).toBe(404);
    expect((await send(release.id, { notes: 'x'.repeat(20_001) })).status).toBe(400);
  });

  it('leaves shipping to people: an agent token is refused, even with force', async () => {
    const release = await dev.createRelease(workspaceId, spaceId, actor(), { name: 'agent-ship' });
    const { issueAgentToken } = await import('@/lib/agent-tokens');
    const { token } = await issueAgentToken({ workspaceId, name: 'shipper', scopes: ['pages:read', 'pages:write'], createdBy: person.userId });
    const { POST } = await import('@/app/api/v1/releases/[id]/ship/route');
    const response = await POST(
      new Request(`http://localhost:3000/api/v1/releases/${release.id}/ship`, {
        method: 'POST',
        body: '{"force":true}',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      }),
      { params: Promise.resolve({ id: release.id }) },
    );
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe('forbidden');
  });

  it('tells a new branch from a merged one, sees a squash, and reopens a branch that got new commits', async () => {
    const stateOf = async (ref: string) => (await dev.listStreams(workspaceId, spaceId)).find((stream) => stream.ref === ref)?.state;
    git(['branch', '-q', 'feature/empty']);
    git(['checkout', '-q', '-b', 'feature/squash']);
    commit('squash1.md', 'one');
    commit('squash2.md', 'two');
    git(['checkout', '-q', 'main']);
    git(['checkout', '-q', '-b', 'feature/fast']);
    commit('fast.md', 'fast');
    git(['checkout', '-q', 'main']);
    await dev.syncStreams(workspaceId, spaceId, actor());
    expect(await stateOf('feature/empty')).toBe('active');
    expect(await stateOf('feature/squash')).toBe('active');

    git(['merge', '-q', '--ff-only', 'feature/fast']);
    git(['merge', '-q', '--squash', 'feature/squash']);
    git(['commit', '-q', '-m', 'squashed']);
    const synced = await dev.syncStreams(workspaceId, spaceId, actor());
    expect(synced.merged.sort()).toEqual(['feature/fast', 'feature/squash']);
    expect(await stateOf('feature/empty')).toBe('active');

    // The default branch moves over the same lines: what was merged stays merged.
    commit('squash1.md', 'rewritten');
    await dev.syncStreams(workspaceId, spaceId, actor());
    expect(await stateOf('feature/squash')).toBe('merged');

    git(['checkout', '-q', 'feature/squash']);
    commit('more.md', 'more');
    git(['checkout', '-q', 'main']);
    await dev.syncStreams(workspaceId, spaceId, actor());
    expect(await stateOf('feature/squash')).toBe('active');
  });

  it('does not take a branch past the first two hundred for a deleted one', async () => {
    const head = git(['rev-parse', 'main']).trim();
    execFileSync('git', ['update-ref', '--stdin'], {
      cwd: origin,
      input: Array.from({ length: 210 }, (_, index) => `create refs/heads/bulk/${index} ${head}\n`).join(''),
    });
    const result = await dev.syncStreams(workspaceId, spaceId, actor());
    expect(result.gone).toEqual([]);
    const streams = await dev.listStreams(workspaceId, spaceId);
    expect(streams.find((stream) => stream.ref === 'feature/empty')?.branch?.present).toBe(true);
    // Two hundred and ten branches through git: more than the usual five seconds on a busy machine.
  }, 20_000);

  it('writes the decision of a stream’s problem into the stream’s documentation', async () => {
    const stream = await dev.createStream(workspaceId, spaceId, actor(), { title: 'Payments', goal: 'Card payments via APP-99' });
    const docsId = await dev.ensureDocsPage(workspaceId, stream.id, actor(), {
      rootTitle: 'Development',
      rootBody: 'root',
      pageTitle: (name) => `Branch ${name}`,
      pageBody: (goal) => goal,
    });
    const opened = await discussions.openDiscussion({
      workspaceId,
      spaceId,
      actor: { ...actor(), label: 'Ada' },
      title: 'Which PSP?',
      body: 'Stripe or Adyen?',
      streamId: stream.id,
    });
    expect(opened.discussion.streamId).toBe(stream.id);
    const resolved = await discussions.resolveDiscussion({
      workspaceId,
      discussionId: opened.discussion.id,
      actor: { ...actor(), label: 'Ada' },
      decision: 'Stripe.',
    });
    expect(resolved.page.parentId).toBe(docsId);
    const problems = await dev.listStreamProblems(workspaceId, stream.id);
    expect(problems).toEqual([expect.objectContaining({ title: 'Which PSP?', status: 'resolved', decisionPageId: resolved.page.id })]);

    // A stream of another space cannot be attached.
    await expect(
      discussions.openDiscussion({ workspaceId, spaceId, actor: { ...actor(), label: 'Ada' }, title: 'x', body: 'y', streamId: randomUUID() }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('validates what a stream may hold', async () => {
    await expect(dev.createStream(workspaceId, spaceId, actor(), { title: 'x', ref: '--upload-pack=evil' })).rejects.toMatchObject({ code: 'validation' });
    await expect(dev.createStream(workspaceId, spaceId, actor(), { title: 'x', issueKeys: ['not a key'] })).rejects.toMatchObject({ code: 'validation' });
    await expect(dev.createStream(workspaceId, spaceId, actor(), { title: 'dup', ref: 'feature/APP-42-login' })).rejects.toMatchObject({ code: 'conflict' });
  });
});
