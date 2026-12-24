import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as ClewwikiDb from '@clewwiki/db';
import type { Database } from '@clewwiki/db';
import type * as DrizzleOrm from 'drizzle-orm';

import { databaseUrl, prepareTestDatabase } from './helpers/database';

/** The forms of a space's development section change what is in that space, whatever id they carry. */

const probe = await prepareTestDatabase();
if (!probe.reachable) console.warn(`[integration] skipping development actions suite: ${probe.reason}`);

process.env.DATABASE_URL = databaseUrl;
process.env.BETTER_AUTH_SECRET ??= 'integration-test-secret-value-not-used-in-production';
process.env.BETTER_AUTH_URL ??= 'http://localhost:3000';

const session = vi.hoisted(() => ({ current: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', async () => {
  const { sessionModuleMock } = await import('./helpers/session-mock');
  return sessionModuleMock(() => session.current);
});
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('next/navigation', () => ({ redirect: () => undefined }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => Object.assign((key: string) => key, { has: () => false }) }));

describe.skipIf(!probe.reachable)('development forms', () => {
  let db: Database;
  let schema: typeof ClewwikiDb;
  let drizzle: typeof DrizzleOrm;
  const tag = `da-${randomUUID().slice(0, 8)}`;
  let workspaceId = '';
  const streams: Record<string, string> = {};

  const form = (spaceKey: string, streamId: string, values: Record<string, string> = {}) => {
    const data = new FormData();
    for (const [key, value] of Object.entries({ spaceKey, streamId, ...values })) data.set(key, value);
    return data;
  };
  const pagesIn = async (key: string) =>
    db
      .select({ id: schema.pages.id })
      .from(schema.pages)
      .innerJoin(schema.spaces, drizzle.eq(schema.spaces.id, schema.pages.spaceId))
      .where(drizzle.and(drizzle.eq(schema.spaces.workspaceId, workspaceId), drizzle.eq(schema.spaces.key, key)));

  beforeAll(async () => {
    schema = await import('@clewwiki/db');
    drizzle = await import('drizzle-orm');
    db = schema.getDatabase();
    const [workspace] = await db.insert(schema.workspaces).values({ name: tag, slug: tag }).returning();
    workspaceId = workspace!.id;
    const { createStream } = await import('@/lib/development/service');
    for (const key of ['MINE', 'THEIRS']) {
      const [space] = await db.insert(schema.spaces).values({ workspaceId, key, name: key }).returning();
      const stream = await createStream(workspaceId, space!.id, { type: 'user', id: 'someone' }, { title: key, goal: 'before' });
      streams[key] = stream.id;
    }
    const [mine] = await db
      .select({ id: schema.spaces.id })
      .from(schema.spaces)
      .where(drizzle.and(drizzle.eq(schema.spaces.workspaceId, workspaceId), drizzle.eq(schema.spaces.key, 'MINE')));
    session.current = { userId: 'someone', role: 'editor', workspace, workspaceId, spaceIds: [mine!.id], writableSpaceIds: [mine!.id] };
  });

  afterAll(async () => {
    if (workspaceId) await db.delete(schema.workspaces).where(drizzle.eq(schema.workspaces.id, workspaceId));
    await schema.getDatabaseHandle().sql.end({ timeout: 5 });
  });

  it('refuse a stream of another space', async () => {
    const actions = await import('@/app/spaces/[key]/development/actions');
    expect(await actions.updateStreamAction({}, form('MINE', streams.THEIRS!, { goal: 'after' }))).toEqual({ error: 'forbidden' });
    expect(await actions.ensureDocsPageAction({}, form('MINE', streams.THEIRS!))).toEqual({ error: 'forbidden' });
    const [row] = await db.select().from(schema.devStreams).where(drizzle.eq(schema.devStreams.id, streams.THEIRS!));
    expect(row).toMatchObject({ goal: 'before', docsPageId: null });
    expect(await pagesIn('THEIRS')).toEqual([]);
  });

  it('change one of their own', async () => {
    const actions = await import('@/app/spaces/[key]/development/actions');
    expect(await actions.updateStreamAction({}, form('MINE', streams.MINE!, { goal: 'after' }))).toEqual({ message: 'saved' });
    expect(await actions.ensureDocsPageAction({}, form('MINE', streams.MINE!))).toEqual({});
    expect(await pagesIn('MINE')).toHaveLength(2);
  });
});
