import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as DrizzleOrm from 'drizzle-orm';
import type * as ClewwikiDb from '@clewwiki/db';
import type { Database, Workspace } from '@clewwiki/db';

import { databaseUrl, prepareTestDatabase } from './helpers/database';
import { createTestAccount } from './helpers/session';
import type { TestAccount } from './helpers/session';

import type * as PageService from '@/lib/pages/service';
import type * as PeopleService from '@/lib/people/service';

/**
 * The page about a person, against a real database: whose work it is, which
 * issue it belongs to, and that nobody reads there what they cannot open.
 */

const probe = await prepareTestDatabase();
if (!probe.reachable) console.warn(`[integration] skipping people suite: ${probe.reason}`);

process.env.DATABASE_URL = databaseUrl;
process.env.BETTER_AUTH_SECRET ??= 'integration-test-secret-value-not-used-in-production';
process.env.BETTER_AUTH_URL ??= 'http://localhost:3000';

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

describe.skipIf(!probe.reachable)('the page about a person', () => {
  let db: Database;
  let schema: typeof ClewwikiDb;
  let drizzle: typeof DrizzleOrm;
  let people: typeof PeopleService;
  let pages: typeof PageService;

  const tag = `pp-${randomUUID().slice(0, 8)}`;
  let workspace: Workspace;
  let other: Workspace;
  let ada: TestAccount;
  let ben: TestAccount;
  let stranger: TestAccount;
  let agentId = '';
  let openId = '';
  let closedId = '';
  let pageId = '';

  const person = (account: TestAccount) => ({ type: 'user' as const, id: account.userId });
  const agent = () => ({ type: 'agent' as const, id: agentId });

  beforeAll(async () => {
    schema = await import('@clewwiki/db');
    drizzle = await import('drizzle-orm');
    db = schema.getDatabase();
    people = await import('@/lib/people/service');
    pages = await import('@/lib/pages/service');

    const [mine] = await db
      .insert(schema.workspaces)
      .values({
        name: tag,
        slug: tag,
        settings: { trackers: [{ id: 't1', name: 'Jira', kind: 'jira', base_url: 'https://jira.example.com', projects: ['OPS'] }] },
      })
      .returning();
    const [theirs] = await db.insert(schema.workspaces).values({ name: `${tag}-o`, slug: `${tag}-o` }).returning();
    workspace = mine!;
    other = theirs!;
    ada = await createTestAccount({ db, schema, workspaceId: workspace.id, role: 'admin', tag });
    ben = await createTestAccount({ db, schema, workspaceId: workspace.id, role: 'editor', tag });
    stranger = await createTestAccount({ db, schema, workspaceId: other.id, role: 'admin', tag: `${tag}-o` });
    const [token] = await db
      .insert(schema.agentTokens)
      .values({
        workspaceId: workspace.id,
        name: 'ada-agent',
        prefix: tag,
        tokenHash: 'x',
        scopes: ['pages:write'],
        ownerId: ada.userId,
        binding: 'owner',
      })
      .returning({ id: schema.agentTokens.id });
    agentId = token!.id;
    const key = tag.slice(3, 7).toUpperCase();
    const made = await db
      .insert(schema.spaces)
      .values([
        { workspaceId: workspace.id, key: `PO${key}`, name: 'Open' },
        { workspaceId: workspace.id, key: `PC${key}`, name: 'Closed', restricted: true },
      ])
      .returning({ id: schema.spaces.id });
    openId = made[0]!.id;
    closedId = made[1]!.id;

    const page = await pages.createPage({
      workspaceId: workspace.id,
      spaceId: openId,
      actor: person(ada),
      title: 'Failover',
      body: 'How failover works. See OPS-7.',
      kind: 'human',
    });
    pageId = page.id;
    const claims = await import('@/lib/claims/service');
    const { claim } = await claims.acquireClaim({
      workspaceId: workspace.id,
      pageId,
      actor: { ...agent(), label: 'ada-agent' },
    });
    await pages.updatePage({
      workspaceId: workspace.id,
      pageId,
      actor: agent(),
      claimId: claim.id,
      baseContentHash: page.contentHash,
      body: 'How failover works. See OPS-7.\n\nTwo steps.',
      note: 'Steps added',
    });
    await pages.createPage({
      workspaceId: workspace.id,
      spaceId: closedId,
      actor: person(ada),
      title: 'A closed page',
      body: 'OPS-8',
      kind: 'human',
    });
    const comments = await import('@/lib/comments/service');
    await comments.openComment({
      workspaceId: workspace.id,
      pageId,
      actor: { ...person(ben), label: 'Ben' },
      body: 'Is it two steps, or is OPS-9 a third?',
    });
  });

  afterAll(async () => {
    if (!probe.reachable) return;
    for (const one of [workspace, other]) {
      if (one) await db.delete(schema.workspaces).where(drizzle.eq(schema.workspaces.id, one.id));
    }
    const ids = [ada, ben, stranger].flatMap((account) => account?.userId ?? []);
    if (ids.length > 0) await db.delete(schema.users).where(drizzle.inArray(schema.users.id, ids));
    await schema.getDatabaseHandle().sql.end({ timeout: 5 });
  });

  const work = (actors: PeopleService.ActorKey[], spaceIds: string[] | null = null, more = {}) =>
    people.listActivity({ workspace, actors, spaceIds, limit: 50, ...more });

  it('knows a person with their agents, and an agent with its person', async () => {
    expect(await people.getPerson(workspace.id, person(ada))).toMatchObject({
      role: 'admin',
      gone: false,
      agents: [{ id: agentId, name: 'ada-agent', gone: false }],
    });
    expect(await people.getPerson(workspace.id, agent())).toMatchObject({ name: 'ada-agent', owner: { id: ada.userId } });
  });

  it('is nobody across organizations, and for an id that is not one', async () => {
    expect(await people.getPerson(workspace.id, person(stranger))).toBeNull();
    expect(await people.getPerson(other.id, person(ada))).toBeNull();
    expect(await people.getPerson(other.id, agent())).toBeNull();
    expect(await people.getPerson(workspace.id, { type: 'agent', id: "x' or 1=1" })).toBeNull();
    expect(await people.listActivity({ workspace: other, actors: [person(ada)], spaceIds: null, limit: 50 })).toEqual([]);
  });

  it('shows whose work was asked for, the latest first', async () => {
    expect((await work([person(ada)])).map((item) => item.title)).toEqual(['A closed page', 'Failover']);
    expect(await work([agent()])).toMatchObject([
      { kind: 'version', version: 2, text: 'Steps added', by: agent(), added: 2, removed: 0 },
    ]);
    expect(await work([person(ada), agent()])).toHaveLength(3);
    expect(await work([person(ben)])).toMatchObject([{ kind: 'comment', pageId, title: 'Failover' }]);
  });

  it('never shows work in a space the reader cannot open', async () => {
    const seen = await work([person(ada), agent()], [openId]);
    expect(seen.map((item) => item.title)).toEqual(['Failover', 'Failover']);
    expect(await work([person(ada)], [])).toEqual([]);
  });

  it('goes by issue: those the page names, and those the words name', async () => {
    const [comment] = await work([person(ben)]);
    expect(comment?.issues.sort()).toEqual(['OPS-7', 'OPS-9']);
    const tasks = people.summariseTasks(await work([person(ada), agent()], [openId]));
    expect(tasks).toMatchObject([{ issue: 'OPS-7', counts: { version: 2 } }]);
  });

  it('keeps the window it was asked for', async () => {
    const all = await work([person(ada), agent()]);
    expect(await work([person(ada), agent()], null, { before: all[0]!.at })).toHaveLength(2);
    expect(await work([person(ada), agent()], null, { since: new Date(Date.now() + 60_000) })).toEqual([]);
  });

  it('counts what was typed in a session somebody else saved', async () => {
    await db
      .update(schema.pageRevisions)
      .set({ contributors: [ben.userId] })
      .where(drizzle.and(drizzle.eq(schema.pageRevisions.pageId, pageId), drizzle.eq(schema.pageRevisions.version, 1)));
    expect(await work([person(ben)])).toMatchObject([{ kind: 'comment' }, { kind: 'version', by: person(ada) }]);
  });

  it('says what is being edited now, as far as the reader can see', async () => {
    // The agent has held its claim since the edit above.
    expect(await people.listCurrentWork(workspace.id, [agent()], null)).toMatchObject([{ pageId, by: agent() }]);
    expect(await people.listCurrentWork(workspace.id, [agent()], [closedId])).toEqual([]);
    expect(await people.listCurrentWork(workspace.id, [person(ben)], null)).toEqual([]);

    // Somebody in a shared session holds nothing of their own; the open editor says it.
    const { recordHeartbeat } = await import('@/lib/presence/live');
    await recordHeartbeat({ workspaceId: workspace.id, userId: ben.userId, pageId, mode: 'viewing', automated: false });
    expect(await people.listCurrentWork(workspace.id, [person(ben)], null)).toEqual([]);
    await recordHeartbeat({ workspaceId: workspace.id, userId: ben.userId, pageId, mode: 'editing', automated: false });
    expect(await people.listCurrentWork(workspace.id, [person(ben)], null)).toMatchObject([{ pageId, by: person(ben) }]);
    expect(await people.listCurrentWork(workspace.id, [person(ben)], [closedId])).toEqual([]);
  });

  it('keeps the page of somebody who left, because their name stays on their work', async () => {
    await db.delete(schema.memberships).where(drizzle.eq(schema.memberships.userId, ben.userId));
    expect(await people.getPerson(workspace.id, person(ben))).toMatchObject({ gone: true, role: null });
  });

  it('folds saves in a row into one line, and keeps a described one apart', () => {
    const at = new Date('2026-10-02T10:00:00Z');
    const version = (number: number, text: string | null = null): PeopleService.Activity => ({
      kind: 'version',
      id: String(number),
      at,
      by: { type: 'user', id: 'a' },
      space: { id: 's', key: 'S' },
      pageId: 'p',
      discussionId: null,
      fileId: null,
      title: 'P',
      text,
      version: number,
      added: 1,
      removed: 0,
      decision: null,
      issues: [],
    });
    const lines = people.foldActivity([version(5), version(4), version(3, 'why'), version(2)], () => 'day');
    expect(lines.map((line) => [line.version, line.count, line.added])).toEqual([
      [5, 2, 2],
      [3, 2, 2],
    ]);
  });
});
