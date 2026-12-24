import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as ClewwikiDb from '@clewwiki/db';
import type { Database } from '@clewwiki/db';
import type * as DrizzleOrm from 'drizzle-orm';

import { databaseUrl, prepareTestDatabase } from './helpers/database';
import { createTestAccount } from './helpers/session';
import type { TestAccount } from './helpers/session';

const probe = await prepareTestDatabase();
if (!probe.reachable) console.warn(`[integration] skipping backlinks suite: ${probe.reason}`);

process.env.DATABASE_URL = databaseUrl;
process.env.BETTER_AUTH_SECRET ??= 'integration-test-secret-value-not-used-in-production';
process.env.BETTER_AUTH_URL ??= 'http://localhost:3000';

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const BASE = 'http://localhost:3000';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;
type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;

describe.skipIf(!probe.reachable)('who links here', () => {
  let db: Database;
  let schema: typeof ClewwikiDb;
  let drizzle: typeof DrizzleOrm;
  const tag = `backlinks-${randomUUID().slice(0, 8)}`;
  let workspaceId = '';
  let admin: TestAccount;
  let outsider: TestAccount;
  const userIds: string[] = [];

  async function call(module: string, method: string, who: TestAccount, target: string, id = '', payload?: unknown) {
    const route = (await import(/* @vite-ignore */ `@/app/api/v1/${module}/route`)) as Record<string, Handler>;
    const response = await route[method]!(
      new Request(`${BASE}/api/v1/${target}`, {
        method,
        headers: { cookie: who.cookie, origin: BASE, 'Content-Type': 'application/json' },
        ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
      }),
      { params: Promise.resolve({ id }) },
    );
    return { status: response.status, body: (await response.json()) as Json };
  }

  async function make(space: string, title: string, body = 'Text.', parentId?: string): Promise<string> {
    const made = await call('pages', 'POST', admin, 'pages', '', { space, title, body, kind: 'human', parent_id: parentId });
    expect(made.status).toBe(201);
    return made.body.page_id as string;
  }

  const linked = async (who: TestAccount, id: string, query = '') => {
    const answer = await call('pages/[id]/backlinks', 'GET', who, `pages/${id}/backlinks${query}`, id);
    return { status: answer.status, titles: ((answer.body.backlinks ?? []) as Json[]).map((link) => link.title as string) };
  };

  beforeAll(async () => {
    schema = await import('@clewwiki/db');
    drizzle = await import('drizzle-orm');
    db = schema.getDatabase();
    const [workspace] = await db.insert(schema.workspaces).values({ name: tag, slug: tag }).returning({ id: schema.workspaces.id });
    workspaceId = workspace!.id;
    admin = await createTestAccount({ db, schema, workspaceId, role: 'admin', tag });
    outsider = await createTestAccount({ db, schema, workspaceId, role: 'editor', tag });
    userIds.push(admin.userId, outsider.userId);
    await db.insert(schema.spaces).values([
      { workspaceId, key: 'OPEN', name: 'Open' },
      { workspaceId, key: 'SHUT', name: 'Shut', restricted: true },
    ]);
  });

  afterAll(async () => {
    if (!db) return;
    await db.delete(schema.workspaces).where(drizzle.eq(schema.workspaces.id, workspaceId));
    await db.delete(schema.users).where(drizzle.inArray(schema.users.id, userIds));
  });

  it('lists the pages whose text links here, and forgets a link that is gone', async () => {
    const target = await make('OPEN', 'Target', 'See [me](/spaces/OPEN/pages/none).');
    const source = await make('OPEN', 'Source', `See [it](/spaces/OPEN/pages/${target.toUpperCase()}#part) and [again](${BASE}/spaces/OPEN/pages/${target}).`);
    await make('OPEN', 'Bystander', `The id alone is not a link: ${target}.`);
    expect(await linked(admin, target)).toEqual({ status: 200, titles: ['Source'] });

    await db.update(schema.pages).set({ body: 'Nothing.' }).where(drizzle.eq(schema.pages.id, source));
    expect((await linked(admin, target)).titles).toEqual([]);
  });

  it('does not name a page in a space the reader cannot see', async () => {
    const target = await make('OPEN', 'Known');
    await make('SHUT', 'Secret source', `[x](/spaces/OPEN/pages/${target})`);
    expect((await linked(admin, target)).titles).toEqual(['Secret source']);
    expect((await linked(outsider, target)).titles).toEqual([]);
    const hidden = await make('SHUT', 'Hidden');
    expect((await linked(outsider, hidden)).status).toBe(404);
    expect((await linked(admin, randomUUID())).status).toBe(404);
  });

  it('counts for a deletion only the links from outside it', async () => {
    const parent = await make('OPEN', 'Parent');
    const child = await make('OPEN', 'Child', 'Text.', parent);
    await make('OPEN', 'Sibling', `[x](/spaces/OPEN/pages/${child})`, parent);
    await make('OPEN', 'Outside', `[x](/spaces/OPEN/pages/${child})`);
    expect((await linked(admin, parent)).titles).toEqual([]);
    expect((await linked(admin, parent, '?subtree=true')).titles).toEqual(['Outside']);
    expect((await linked(admin, parent, '?subtree=maybe')).status).toBe(400);
  });

  it('answers from the index', async () => {
    const plan = await db.transaction(async (tx) => {
      await tx.execute(drizzle.sql`set local enable_seqscan = off`);
      return tx.execute(drizzle.sql`explain select id from pages where page_link_ids(body) && ${`{${randomUUID()}}`}::text[]`);
    });
    expect(JSON.stringify(plan)).toContain('pages_links_idx');
  });
});
