import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type * as ClewwikiDb from '@clewwiki/db';
import type { Database } from '@clewwiki/db';
import type * as DrizzleOrm from 'drizzle-orm';

import { databaseUrl, prepareTestDatabase } from './helpers/database';
import { createTestAccount } from './helpers/session';
import type { TestAccount } from './helpers/session';

const probe = await prepareTestDatabase();
if (!probe.reachable) console.warn(`[integration] skipping audit suite: ${probe.reason}`);

process.env.DATABASE_URL = databaseUrl;
process.env.BETTER_AUTH_SECRET ??= 'integration-test-secret-value-not-used-in-production';
process.env.BETTER_AUTH_URL ??= 'http://localhost:3000';

const BASE = 'http://localhost:3000';
type Entry = { id: string; action: string; actor: { type: string; id: string } };

describe.skipIf(!probe.reachable)('reading the audit log', () => {
  let db: Database;
  let schema: typeof ClewwikiDb;
  let drizzle: typeof DrizzleOrm;
  const tag = `audit-${randomUUID().slice(0, 8)}`;
  let workspaceId = '';
  let otherWorkspaceId = '';
  let admin: TestAccount;
  let editor: TestAccount;
  const tokenId = randomUUID();
  const pageId = randomUUID();

  async function get(who: TestAccount, query: string): Promise<Response> {
    const { GET } = await import('@/app/api/v1/audit/route');
    return GET(new Request(`${BASE}/api/v1/audit?${query}`, { headers: { cookie: who.cookie } }));
  }
  const entries = async (query: string): Promise<Entry[]> => {
    const response = await get(admin, query);
    expect(response.status).toBe(200);
    return ((await response.json()) as { entries: Entry[] }).entries;
  };
  const actions = async (query: string) => (await entries(query)).map((entry) => entry.action);

  beforeAll(async () => {
    schema = await import('@clewwiki/db');
    drizzle = await import('drizzle-orm');
    db = schema.getDatabase();
    const made = await db
      .insert(schema.workspaces)
      .values([{ name: tag, slug: tag }, { name: `${tag}-b`, slug: `${tag}-b` }])
      .returning();
    workspaceId = made[0]!.id;
    otherWorkspaceId = made[1]!.id;
    admin = await createTestAccount({ db, schema, workspaceId, role: 'admin', tag });
    editor = await createTestAccount({ db, schema, workspaceId, role: 'editor', tag });
    await db.delete(schema.auditLog).where(drizzle.eq(schema.auditLog.workspaceId, workspaceId));
    const at = (minute: number) => new Date(Date.UTC(2026, 0, 5, 12, minute));
    const user = { workspaceId, actorType: 'user' as const, actorId: admin.userId };
    const agent = { workspaceId, actorType: 'agent' as const, actorId: tokenId };
    await db.insert(schema.auditLog).values([
      { ...user, action: 'auth.signed_in', target: 'login', createdAt: at(1) },
      { ...agent, action: 'api.request', target: '/api/v1/pages', createdAt: at(2) },
      { ...agent, action: 'claim.acquired', target: randomUUID(), createdAt: at(3) },
      { ...agent, action: 'page.updated', target: pageId, metadata: { path: '=1+1' }, createdAt: at(4) },
      { ...user, action: 'page.deleted', target: pageId, createdAt: at(5) },
      { workspaceId: otherWorkspaceId, actorType: 'user', actorId: 'x', action: 'page.created', createdAt: at(6) },
    ]);
  });

  afterAll(async () => {
    if (!db) return;
    await db.delete(schema.workspaces).where(drizzle.inArray(schema.workspaces.id, [workspaceId, otherWorkspaceId]));
    await db.delete(schema.users).where(drizzle.inArray(schema.users.id, [admin.userId, editor.userId]));
  });

  it('narrows by group, actor and time', async () => {
    expect(await actions('')).toEqual(['page.deleted', 'page.updated', 'claim.acquired', 'api.request', 'auth.signed_in']);
    expect(await actions('group=main')).toEqual(['page.deleted', 'page.updated', 'auth.signed_in']);
    expect(await actions('group=claims')).toEqual(['claim.acquired']);
    expect(await actions('group=pages&actor_type=agent')).toEqual(['page.updated']);
    expect(await actions(`actor_type=user&actor_id=${admin.userId}`)).toEqual(['page.deleted', 'auth.signed_in']);
    expect(await actions('since=2026-01-05T12:03:00Z&until=2026-01-05T12:05:00Z')).toEqual(['page.updated', 'claim.acquired']);
    expect((await get(admin, 'group=nonsense')).status).toBe(400);
  });

  it('goes on after the last row read, without a repeat or a gap', async () => {
    const seen: string[] = [];
    let before = '';
    for (let step = 0; step < 6; step += 1) {
      const page = await entries(`limit=2${before && `&before=${before}`}`);
      seen.push(...page.map((entry) => entry.action));
      if (page.length < 2) break;
      before = page.at(-1)!.id;
    }
    expect(seen).toEqual(['page.deleted', 'page.updated', 'claim.acquired', 'api.request', 'auth.signed_in']);
  });

  it('gives a CSV of what matches and records that it did', async () => {
    const response = await get(admin, 'group=pages&format=csv');
    expect(response.headers.get('content-type')).toContain('text/csv');
    expect(response.headers.get('content-disposition')).toContain('attachment');
    const rows = (await response.text()).trim().split('\r\n');
    expect(rows).toHaveLength(3);
    expect(rows[1]).toContain('page.deleted');
    expect(rows[2]).toContain(",'=1+1,");
    expect(await actions('group=spaces')).toEqual(['audit.exported']);
  });

  it('is for administrators', async () => {
    expect((await get(editor, 'format=csv')).status).toBe(403);
    expect((await get(editor, '')).status).toBe(403);
  });
});
