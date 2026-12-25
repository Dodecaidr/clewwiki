import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type * as ClewwikiDb from '@clewwiki/db';
import type { Database } from '@clewwiki/db';
import type * as DrizzleOrm from 'drizzle-orm';
import type * as Freshness from '@/lib/pages/freshness';

import { databaseUrl, prepareTestDatabase } from './helpers/database';
import { createTestAccount } from './helpers/session';
import type { TestAccount } from './helpers/session';

const probe = await prepareTestDatabase();
if (!probe.reachable) console.warn(`[integration] skipping freshness suite: ${probe.reason}`);

process.env.DATABASE_URL = databaseUrl;
process.env.BETTER_AUTH_SECRET ??= 'integration-test-secret-value-not-used-in-production';
process.env.BETTER_AUTH_URL ??= 'http://localhost:3000';

const DAY = 86_400_000;

describe.skipIf(!probe.reachable)('what changed, and what has not for long', () => {
  let db: Database;
  let schema: typeof ClewwikiDb;
  let drizzle: typeof DrizzleOrm;
  let freshness: typeof Freshness;
  const tag = `fresh-${randomUUID().slice(0, 8)}`;
  const agent = randomUUID();
  let workspaceId = '';
  let person: TestAccount;
  let first = '';
  let second = '';

  /** A page whose versions were written so many days ago, by a person or an agent. */
  async function page(spaceId: string, title: string, versions: Array<[days: number, by: 'user' | 'agent']>, more: object = {}) {
    const at = (days: number) => new Date(Date.now() - days * DAY);
    const who = (by: 'user' | 'agent') => (by === 'user' ? person.userId : agent);
    const [last, lastBy] = versions[versions.length - 1]!;
    const [row] = await db
      .insert(schema.pages)
      .values({
        workspaceId,
        spaceId,
        path: `/${title.toLowerCase()}`,
        title,
        contentHash: 'x',
        version: versions.length,
        createdByType: versions[0]![1],
        createdById: who(versions[0]![1]),
        updatedByType: lastBy,
        updatedById: who(lastBy),
        updatedAt: at(last),
        ...more,
      })
      .returning({ id: schema.pages.id });
    await db.insert(schema.pageRevisions).values(
      versions.map(([days, by], index) => ({
        pageId: row!.id,
        version: index + 1,
        title,
        body: 'x',
        contentHash: 'x',
        authorType: by,
        authorId: who(by),
        linesAdded: 2,
        linesRemoved: 1,
        createdAt: at(days),
      })),
    );
    return row!.id;
  }

  beforeAll(async () => {
    schema = await import('@clewwiki/db');
    drizzle = await import('drizzle-orm');
    freshness = await import('@/lib/pages/freshness');
    db = schema.getDatabase();
    const [workspace] = await db.insert(schema.workspaces).values({ name: tag, slug: tag }).returning({ id: schema.workspaces.id });
    workspaceId = workspace!.id;
    person = await createTestAccount({ db, schema, workspaceId, role: 'editor', tag });
    const made = await db
      .insert(schema.spaces)
      .values([
        { workspaceId, key: 'ONE', name: 'One' },
        { workspaceId, key: 'TWO', name: 'Two' },
      ])
      .returning({ id: schema.spaces.id });
    first = made[0]!.id;
    second = made[1]!.id;
  });

  afterAll(async () => {
    await db.delete(schema.workspaces).where(drizzle.eq(schema.workspaces.id, workspaceId));
    await db.delete(schema.users).where(drizzle.eq(schema.users.id, person.userId));
  });

  it('lists each page once, with what the period holds', async () => {
    await page(first, 'Busy', [[40, 'user'], [5, 'agent'], [3, 'agent'], [1, 'user']]);
    await page(second, 'Created', [[2, 'agent']]);
    await page(second, 'Earlier', [[20, 'user']]);
    await page(first, 'Archived', [[1, 'user']], { archivedAt: new Date() });
    await page(first, 'Deleted', [[1, 'user']], { deletedAt: new Date() });

    const list = (days: number, more: object = {}) =>
      freshness.listPagesChangedSince({ workspaceId, spaceIds: [first, second], days, limit: 50, ...more });

    const week = await list(7);
    expect(week.map((row) => row.title)).toEqual(['Busy', 'Created']);
    expect(week[0]).toMatchObject({ versions: 3, firstVersion: 2, version: 4, added: 6, removed: 3 });
    expect(week[0]!.authors.map((author) => author.type)).toEqual(['user', 'agent']);

    expect((await list(30)).map((row) => row.title)).toEqual(['Busy', 'Created', 'Earlier']);
    expect((await list(30, { authorType: 'agent' })).map((row) => [row.title, row.versions])).toEqual([['Created', 1], ['Busy', 2]]);
    expect((await list(30, { spaceIds: [second] })).map((row) => row.title)).toEqual(['Created', 'Earlier']);
    expect((await list(30, { limit: 1, offset: 1 })).map((row) => row.title)).toEqual(['Created']);
    expect(await list(30, { spaceIds: [] })).toEqual([]);
  });

  it('lists what nobody wrote or confirmed, and drops what is confirmed', async () => {
    const [space] = await db.insert(schema.spaces).values({ workspaceId, key: 'OLD', name: 'Old' }).returning({ id: schema.spaces.id });
    const spaceId = space!.id;
    const oldest = await page(spaceId, 'Oldest', [[500, 'user']]);
    await page(spaceId, 'Older', [[200, 'agent']]);
    await page(spaceId, 'Recent', [[10, 'user']]);
    await page(spaceId, 'Vouched', [[500, 'user']], { confirmedAt: new Date(Date.now() - 30 * DAY), confirmedById: person.userId });
    const titles = async (days: number) =>
      (await freshness.listStalePages({ workspaceId, spaceId, days, limit: 50 })).map((row) => row.title);

    expect(await titles(180)).toEqual(['Oldest', 'Older']);
    expect(await titles(365)).toEqual(['Oldest']);

    const who = { id: person.userId, label: 'Somebody' };
    await expect(freshness.confirmPage({ workspaceId, pageId: oldest, version: 2, person: who })).rejects.toMatchObject({ code: 'stale_base' });
    await freshness.confirmPage({ workspaceId, pageId: oldest, version: 1, person: who });
    expect(await titles(180)).toEqual(['Older']);

    const { getPageById } = await import('@/lib/pages/service');
    const { confirmedSinceWritten } = await import('@/lib/pages/serialize');
    const stored = (await getPageById(workspaceId, oldest))!;
    expect(stored.version).toBe(1);
    expect(confirmedSinceWritten(stored)).not.toBeNull();
    expect(confirmedSinceWritten({ ...stored, updatedAt: new Date(Date.now() + DAY) })).toBeNull();
  });

  it('goes by the day a page was last changed where it was imported from', async () => {
    const imports = await import('@/lib/imports/service');
    const [space] = await db.insert(schema.spaces).values({ workspaceId, key: 'IMP', name: 'Imported' }).returning();
    const actor = { type: 'user' as const, id: person.userId, label: 'x' };
    const node = (title: string, days?: number) => ({
      sourceId: title,
      parentSourceId: null,
      title,
      kind: 'human' as const,
      markdown: 'Text.',
      warnings: [],
      ordering: 0,
      ...(days === undefined ? {} : { updatedAt: new Date(Date.now() - days * DAY) }),
    });
    const bring = async (source: 'confluence' | 'markdown', nodes: Array<ReturnType<typeof node>>) => {
      const staged = await imports.createImport({ workspaceId, spaceId: space!.id, spaceKey: 'IMP', actor, source, parse: async () => ({ source, nodes, params: {}, warnings: [] }) });
      await imports.applyImport({ workspaceId, importId: staged.id, actor });
    };
    await bring('confluence', [node('Forgotten', 700), node('Fresh', 3), node('Undated'), node('Tomorrow', -400)]);
    // The day a file in an archive carries is the day the archive was made, or none at all.
    await bring('markdown', [node('From a file', 700)]);

    const stale = await freshness.listStalePages({ workspaceId, spaceId: space!.id, days: 180, limit: 50 });
    expect(stale.map((row) => row.title)).toEqual(['Forgotten']);
    expect(Math.round((Date.now() - stale[0]!.at.getTime()) / DAY)).toBe(700);

    // Written here, it is as old as that.
    const { acquireClaim } = await import('@/lib/claims/service');
    const { getPageById, updatePage } = await import('@/lib/pages/service');
    const page = (await getPageById(workspaceId, stale[0]!.id))!;
    const claim = await acquireClaim({ workspaceId, pageId: page.id, actor: { type: 'user', id: person.userId, label: 'x' } });
    await updatePage({
      workspaceId,
      pageId: page.id,
      actor: { type: 'user', id: person.userId },
      body: 'New text.',
      claimId: claim.claim.id,
      baseContentHash: page.contentHash,
    });
    expect(await freshness.listStalePages({ workspaceId, spaceId: space!.id, days: 180, limit: 50 })).toEqual([]);
  });
});
