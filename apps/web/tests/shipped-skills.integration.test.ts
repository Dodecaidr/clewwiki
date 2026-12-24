import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as ClewwikiDb from '@clewwiki/db';
import type { Database } from '@clewwiki/db';

import { databaseUrl, prepareTestDatabase } from './helpers/database';

import type * as SkillActions from '@/app/spaces/skill-actions';
import type * as SkillsService from '@/lib/skills/service';
import type * as Shipped from '@/lib/skills/shipped';

const probe = await prepareTestDatabase();
if (!probe.reachable) {
  console.warn(`[integration] skipping shipped skills suite: ${probe.reason}`);
}

process.env.DATABASE_URL = databaseUrl;
process.env.BETTER_AUTH_SECRET ??= 'integration-test-secret-value-not-used-in-production';
process.env.BETTER_AUTH_URL ??= 'http://localhost:3000';

// The actions read the signed-in administrator from the request; here the
// session is whatever this suite says it is.
const session = vi.hoisted(() => ({ current: null as null | Record<string, unknown> }));
// A session as `getSessionContext` builds it: the workspace's id beside the
// workspace, and no restricted space hidden from the person unless a test says so.
vi.mock('@/lib/session', async () => {
  const { sessionModuleMock } = await import('./helpers/session-mock');
  return sessionModuleMock(
    () =>
      session.current && {
        workspaceId: (session.current.workspace as { id: string } | undefined)?.id,
        spaceIds: null,
        ...session.current,
      },
  );
});
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

describe.skipIf(!probe.reachable)('adding the skills that ship with clewwiki', () => {
  let db: Database;
  let schema: typeof ClewwikiDb;
  let actions: typeof SkillActions;
  let service: typeof SkillsService;
  let shipped: typeof Shipped;

  const suiteTag = `sh-${randomUUID().slice(0, 8)}`;
  const slug = '02-readable-tasks';
  let workspaceId = '';
  let spaceId = '';

  const add = async (values: Record<string, string> = {}): Promise<unknown> => {
    const data = new FormData();
    data.set('spaceKey', 'SHIP');
    for (const [key, value] of Object.entries(values)) data.set(key, value);
    return actions.addShippedSkillsAction({}, data).catch((error: Error) => error.message);
  };
  const states = async (): Promise<string[]> => (await shipped.shippedSkillsFor(workspaceId, spaceId)).map((skill) => skill.state);

  beforeAll(async () => {
    schema = await import('@clewwiki/db');
    db = schema.getDatabase();
    actions = await import('@/app/spaces/skill-actions');
    service = await import('@/lib/skills/service');
    shipped = await import('@/lib/skills/shipped');
    const [workspace] = await db
      .insert(schema.workspaces)
      .values({ name: `Shipped ${suiteTag}`, slug: `${suiteTag}-ws` })
      .returning();
    workspaceId = workspace!.id;
    const [space] = await db.insert(schema.spaces).values({ workspaceId, key: 'SHIP', name: 'Shipped skills' }).returning();
    spaceId = space!.id;
    session.current = { userId: 'editor-user', name: 'Editor', email: 'e@example.test', role: 'editor', workspace };
  });

  afterAll(async () => {
    if (!schema) return;
    const { eq } = await import('drizzle-orm');
    if (workspaceId) await db.delete(schema.workspaces).where(eq(schema.workspaces.id, workspaceId));
    await schema.getDatabaseHandle().sql.end({ timeout: 5 });
  });

  it('refuses a viewer, a space that is not there and an archived one', async () => {
    const editor = session.current;
    session.current = { ...editor, role: 'viewer' };
    expect(await add()).toEqual({ error: 'forbidden' });
    session.current = editor;
    expect(await add({ spaceKey: 'NONE' })).toEqual({ error: 'not_found' });

    const { eq } = await import('drizzle-orm');
    await db.update(schema.spaces).set({ archivedAt: new Date() }).where(eq(schema.spaces.id, spaceId));
    expect(await add()).toEqual({ error: 'conflict' });
    await db.update(schema.spaces).set({ archivedAt: null }).where(eq(schema.spaces.id, spaceId));
    expect(new Set(await states())).toEqual(new Set(['new']));
  });

  it('adds all of them with their files, once', async () => {
    expect(await add()).toBe('redirect:/spaces/SHIP/skills');
    expect(await add()).toBe('redirect:/spaces/SHIP/skills');
    expect(new Set(await states())).toEqual(new Set(['same']));
    const core = await service.getSkillBySlug(workspaceId, spaceId, '01-readable-core');
    expect((await service.listSkillFiles(core!.id)).map((file) => file.path)).toContain('scripts/readcheck.py');
    expect(await service.listSkillRevisions(core!.id)).toHaveLength(1);
  });

  it('leaves what the team edited, replaces it when told to, and keeps the edit in the history', async () => {
    const actor = { type: 'user' as const, id: 'editor-user' };
    await service.updateSkill({ workspaceId, spaceId, spaceKey: 'SHIP', slug, actor, body: 'Our own rules.' });
    await add();
    const edited = await service.getSkillBySlug(workspaceId, spaceId, slug);
    expect(edited!.body).toBe('Our own rules.');

    await add({ replace: 'true' });
    expect(new Set(await states())).toEqual(new Set(['same']));
    expect((await service.listSkillRevisions(edited!.id)).map((revision) => revision.body)).toContain('Our own rules.');
  });
});
