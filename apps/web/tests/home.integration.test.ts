import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as DrizzleOrm from 'drizzle-orm';
import type * as ClewwikiDb from '@clewwiki/db';
import type { Database, Workspace } from '@clewwiki/db';

import { databaseUrl, prepareTestDatabase } from './helpers/database';
import { createTestAccount } from './helpers/session';
import type { TestAccount } from './helpers/session';

import type * as HomeModule from '@/lib/home';
import type * as ReviewService from '@/lib/reviews/service';
import type * as PageService from '@/lib/pages/service';

/** The front page and the search page, against a real database: what each of them reads, and from where. */

const probe = await prepareTestDatabase();

if (!probe.reachable) {
  console.warn(`[integration] skipping home suite: ${probe.reason}`);
}

process.env.DATABASE_URL = databaseUrl;
process.env.BETTER_AUTH_SECRET ??= 'integration-test-secret-value-not-used-in-production';
process.env.BETTER_AUTH_URL ??= 'http://localhost:3000';

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

describe.skipIf(!probe.reachable)('front page', () => {
  let db: Database;
  let schema: typeof ClewwikiDb;
  let drizzle: typeof DrizzleOrm;
  let home: typeof HomeModule;
  let reviews: typeof ReviewService;
  let pages: typeof PageService;

  const tag = `hm-${randomUUID().slice(0, 8)}`;
  let workspace: Workspace;
  let admin: TestAccount;
  let writer: TestAccount;
  let ownAgent = '';
  let strangeAgent = '';
  let open = '';
  let closed = '';
  let guide = '';
  let secret = '';

  const agentOf = async (name: string, ownerId: string): Promise<string> => {
    const { generateAgentToken } = await import('@/lib/agent-token-crypto');
    const made = generateAgentToken();
    const [row] = await db
      .insert(schema.agentTokens)
      .values({
        workspaceId: workspace.id,
        name,
        prefix: made.prefix,
        tokenHash: made.tokenHash,
        scopes: ['pages:read', 'pages:write'],
        ownerId,
        binding: 'owner',
      })
      .returning({ id: schema.agentTokens.id });
    return row?.id ?? '';
  };

  const write = async (spaceId: string, title: string, actor: { type: 'user' | 'agent'; id: string }, body = 'text') =>
    (await pages.createPage({ workspaceId: workspace.id, spaceId, actor, title, body, kind: 'human' })).id;

  beforeAll(async () => {
    schema = await import('@clewwiki/db');
    drizzle = await import('drizzle-orm');
    db = schema.getDatabase();
    home = await import('@/lib/home');
    reviews = await import('@/lib/reviews/service');
    pages = await import('@/lib/pages/service');

    const [made] = await db.insert(schema.workspaces).values({ name: `Home ${tag}`, slug: `home-${tag}` }).returning();
    if (!made) throw new Error('no workspace');
    workspace = made;
    admin = await createTestAccount({ db, schema, workspaceId: workspace.id, role: 'admin', tag });
  });

  afterAll(async () => {
    if (!probe.reachable) return;
    if (workspace) await db.delete(schema.workspaces).where(drizzle.eq(schema.workspaces.id, workspace.id));
    const ids = [admin?.userId, writer?.userId].filter((id): id is string => typeof id === 'string');
    if (ids.length > 0) await db.delete(schema.users).where(drizzle.inArray(schema.users.id, ids));
    await schema.getDatabaseHandle().sql.end({ timeout: 5 });
  });

  it('ticks off the first steps as they are taken', async () => {
    expect(await home.getFirstSteps(workspace.id, admin.userId)).toEqual({ space: false, page: false, people: false, agent: false });
    const key = tag.slice(3, 7).toUpperCase();
    const made = await db
      .insert(schema.spaces)
      .values([
        { workspaceId: workspace.id, key: `HO${key}`, name: 'Open' },
        { workspaceId: workspace.id, key: `HC${key}`, name: 'Closed', restricted: true },
      ])
      .returning({ id: schema.spaces.id });
    open = made[0]?.id ?? '';
    closed = made[1]?.id ?? '';
    writer = await createTestAccount({ db, schema, workspaceId: workspace.id, role: 'editor', tag: `${tag}-w` });
    expect(await home.getFirstSteps(workspace.id, admin.userId)).toEqual({ space: true, page: false, people: true, agent: false });
    ownAgent = await agentOf('own-agent', writer.userId);
    strangeAgent = await agentOf('strange-agent', admin.userId);
    guide = await write(open, 'Deploy guide', { type: 'user', id: writer.userId }, 'How to **deploy** the gateway [[draft]].');
    secret = await write(closed, 'Closed deploy', { type: 'agent', id: ownAgent });
    expect(await home.getFirstSteps(workspace.id, admin.userId)).toEqual({ space: true, page: true, people: true, agent: true });
    await db.update(schema.agentTokens).set({ revokedAt: new Date() }).where(drizzle.eq(schema.agentTokens.workspaceId, workspace.id));
    expect((await home.getFirstSteps(workspace.id, admin.userId)).agent).toBe(false);
  });

  it('continues with pages the person or their agents touched, each once, in the spaces they see', async () => {
    const byAgent = await write(open, 'Agent notes', { type: 'agent', id: ownAgent });
    await write(open, 'Somebody else', { type: 'agent', id: strangeAgent });
    const ask = (spaceIds: string[]) => home.listRecentWork({ workspace, userId: writer.userId, spaceIds, limit: 5 });
    expect((await ask([open])).map((item) => item.pageId)).toEqual([byAgent, guide]);
    expect((await ask([open, closed])).map((item) => item.pageId)).toEqual([byAgent, secret, guide]);
    expect(await ask([])).toEqual([]);
  });

  it('lists changed pages and counts what waits for review only in the spaces it is given', async () => {
    expect((await home.listChangedPages(workspace.id, [open], 10)).map((page) => page.title)).toEqual([
      'Somebody else',
      'Agent notes',
      'Deploy guide',
    ]);
    expect(await home.listChangedPages(workspace.id, [], 10)).toEqual([]);
    expect([...(await reviews.countPendingBySpace(workspace.id, [open]))]).toEqual([[open, 2]]);
    expect((await reviews.countPendingBySpace(workspace.id, [open, closed])).get(closed)).toBe(1);
    expect((await reviews.countPendingBySpace(workspace.id, [])).size).toBe(0);
  });

  it('names administrators and nobody else', async () => {
    const names = await home.listAdministratorNames(workspace.id);
    expect(names).toHaveLength(1);
  });

  it('marks what was searched for without touching the text around it', async () => {
    const [hit] = await pages.searchPages(workspace.id, { query: 'deploy', spaceIds: [open] });
    expect(hit?.marked.title).toEqual([
      { text: 'Deploy', hit: true },
      { text: ' guide', hit: false },
    ]);
    expect(hit?.marked.snippet.filter((piece) => piece.hit).map((piece) => piece.text)).toEqual(['deploy']);
    expect(hit?.snippet).toContain('deploy** the gateway [[draft');
    expect(await pages.searchPages(workspace.id, { query: 'deploy', spaceIds: [open], kind: 'technical' })).toEqual([]);
  });
});
