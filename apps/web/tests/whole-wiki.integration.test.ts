import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as DrizzleOrm from 'drizzle-orm';
import type * as ClewwikiDb from '@clewwiki/db';
import type { Database } from '@clewwiki/db';
import { DEFAULT_IMPORT_LIMITS, readZip } from '@clewwiki/import';

import { databaseUrl, prepareTestDatabase } from './helpers/database';
import { createTestAccount } from './helpers/session';
import type { TestAccount } from './helpers/session';

import type * as PageService from '@/lib/pages/service';

/** What is read across spaces: the archive of everything, links to pages that are gone, skills that were changed. */

const probe = await prepareTestDatabase();
if (!probe.reachable) console.warn(`[integration] skipping whole wiki suite: ${probe.reason}`);

process.env.DATABASE_URL = databaseUrl;
process.env.BETTER_AUTH_SECRET ??= 'integration-test-secret-value-not-used-in-production';
process.env.BETTER_AUTH_URL ??= 'http://localhost:3000';

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

describe.skipIf(!probe.reachable)('the whole wiki', () => {
  let db: Database;
  let schema: typeof ClewwikiDb;
  let drizzle: typeof DrizzleOrm;
  let pages: typeof PageService;
  const tag = `ww-${randomUUID().slice(0, 8)}`;
  let workspaceId = '';
  let elsewhereId = '';
  let admin: TestAccount;
  let editor: TestAccount;
  let open = '';
  let closed = '';
  const agent = { type: 'agent' as const, id: randomUUID() };

  const write = async (spaceId: string, title: string, body: string) =>
    (await pages.createPage({ workspaceId, spaceId, actor: { type: 'user', id: admin.userId }, title, body, kind: 'human' })).id;

  beforeAll(async () => {
    schema = await import('@clewwiki/db');
    drizzle = await import('drizzle-orm');
    db = schema.getDatabase();
    pages = await import('@/lib/pages/service');
    const made = await db
      .insert(schema.workspaces)
      .values([
        { name: tag, slug: tag },
        { name: `Else ${tag}`, slug: `else-${tag}` },
      ])
      .returning();
    workspaceId = made[0]!.id;
    elsewhereId = made[1]!.id;
    admin = await createTestAccount({ db, schema, workspaceId, role: 'admin', tag });
    editor = await createTestAccount({ db, schema, workspaceId, role: 'editor', tag });
    const spaces = await db
      .insert(schema.spaces)
      .values([
        { workspaceId, key: 'OPEN', name: 'Open' },
        { workspaceId, key: 'SHUT', name: 'Shut', restricted: true },
        { workspaceId: elsewhereId, key: 'ELSE', name: 'Not ours' },
      ])
      .returning({ id: schema.spaces.id });
    open = spaces[0]!.id;
    closed = spaces[1]!.id;
  });

  afterAll(async () => {
    if (!probe.reachable) return;
    await db.delete(schema.workspaces).where(drizzle.inArray(schema.workspaces.id, [workspaceId, elsewhereId]));
    await db.delete(schema.users).where(drizzle.inArray(schema.users.id, [admin.userId, editor.userId]));
    await schema.getDatabaseHandle().sql.end({ timeout: 5 });
  });

  it('comes in one archive, with links between the spaces, for an administrator only', async () => {
    const plan = await write(closed, 'Plan', 'Secret plan.');
    await write(open, 'Start', `See [the plan](/spaces/SHUT/pages/${plan}).`);
    await db.update(schema.spaces).set({ archivedAt: new Date() }).where(drizzle.eq(schema.spaces.id, closed));

    const { GET } = await import('@/app/api/v1/export/route');
    const ask = (who: TestAccount | null, query = '') =>
      GET(new Request(`http://localhost:3000/api/v1/export${query}`, { headers: who ? { cookie: who.cookie } : {} }));
    expect((await ask(null)).status).toBe(401);
    const refused = await ask(editor);
    expect([refused.status, (await refused.json()).error.code]).toEqual([403, 'forbidden']);
    expect((await ask(admin, '?files=all')).status).toBe(400);

    const response = await ask(admin, '?files=latest');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-disposition')).toBe(`attachment; filename="${tag}.zip"`);
    const entries = readZip(new Uint8Array(await response.arrayBuffer()), { limits: DEFAULT_IMPORT_LIMITS });
    const text = (name: string) => new TextDecoder().decode(entries.find((entry) => entry.name === name)?.data);
    expect(entries.map((entry) => entry.name).sort()).toEqual(['OPEN/_files.json', 'OPEN/start.md', 'SHUT/_files.json', 'SHUT/plan.md', '_export.json']);
    expect(text('OPEN/start.md')).toContain('[the plan](../SHUT/plan.md)');
    expect(JSON.parse(text('_export.json'))).toMatchObject({
      organization: tag,
      spaces: [{ key: 'OPEN', pages: 1 }, { key: 'SHUT', pages: 1 }],
      left_out: [],
    });
    const [logged] = await db
      .select()
      .from(schema.auditLog)
      .where(drizzle.and(drizzle.eq(schema.auditLog.workspaceId, workspaceId), drizzle.eq(schema.auditLog.action, 'workspace.exported')));
    expect(logged).toMatchObject({ actorId: admin.userId });
  });

  it('leaves out a space that cannot be read, and says so', async () => {
    const { exportOrganization } = await import('@/lib/spaces/export');
    const archive = exportOrganization({
      slug: 'x',
      spaces: [{ id: '1', key: 'BAD', name: 'Bad' }, { id: '2', key: 'GOOD', name: 'Good' }],
      places: [],
      load: async (space) => {
        if (space.key === 'BAD') throw new Error('gone');
        return { pages: [], images: async () => [], openImage: async () => null };
      },
    });
    vi.spyOn(console, 'error').mockImplementationOnce(() => undefined);
    const entries = readZip(new Uint8Array(await new Response(archive.body).arrayBuffer()), { limits: DEFAULT_IMPORT_LIMITS });
    expect(JSON.parse(new TextDecoder().decode(entries[0]!.data))).toMatchObject({
      spaces: [{ key: 'GOOD', pages: 0 }],
      left_out: [{ key: 'BAD', reason: 'the space could not be read' }],
    });
  });

  it('says that a link leads to a deleted page, and nothing about a hidden one', async () => {
    const { goneLinks } = await import('@/lib/pages/gone-links');
    const { renderMarkdown } = await import('@/lib/pages/markdown');
    const live = await write(open, 'Live', '');
    const trashed = await write(open, 'Trashed', '');
    const hidden = await write(closed === '' ? open : await reopened(), 'Hidden', '');
    const purged = randomUUID();
    await db.update(schema.pages).set({ deletedAt: new Date() }).where(drizzle.inArray(schema.pages.id, [trashed, hidden]));
    const body = [
      `[a](/spaces/OPEN/pages/${live})`,
      `[b](/spaces/OPEN/pages/${trashed}#part)`,
      `[c](http://localhost:3000/pages/${purged})`,
      `[d](/spaces/SHUT/pages/${hidden})`,
      `[e](https://example.com/pages/${purged})`,
      `\`/spaces/OPEN/pages/${trashed}\``,
    ].join('\n\n');
    const draw = async (spaceIds: string[] | null) =>
      renderMarkdown(body, { goneLink: 'gone' }, undefined, null, null, undefined, undefined, await goneLinks(workspaceId, spaceIds, body));
    const marked = (html: string) => [...html.matchAll(/class="gone-link">(\w)<\/a><span class="gone-note"> \(gone\)<\/span>/g)].map((m) => m[1]);
    // Nothing is left of a purged page that would say who could see it.
    expect(marked(await draw([open]))).toEqual(['b']);
    expect(marked(await draw(null))).toEqual(['b', 'c', 'd']);
    expect(await goneLinks(workspaceId, null, `[a](/spaces/OPEN/pages/${live})`)).toBeNull();
    const [other] = await db
      .select({ id: schema.spaces.id })
      .from(schema.spaces)
      .where(drizzle.eq(schema.spaces.workspaceId, elsewhereId));
    const theirs = await pages.createPage({ workspaceId: elsewhereId, spaceId: other!.id, actor: { type: 'user', id: admin.userId }, title: 'Theirs', body: '', kind: 'human' });
    expect(await goneLinks(workspaceId, null, `[a](/spaces/ELSE/pages/${theirs.id})`)).toBeNull();
  });

  const reopened = async (): Promise<string> => {
    await db.update(schema.spaces).set({ archivedAt: null }).where(drizzle.eq(schema.spaces.id, closed));
    return closed;
  };

  it('names the skills agents changed, until a person has written them', async () => {
    const skills = await import('@/lib/skills/service');
    const base = { workspaceId, spaceId: open, spaceKey: 'OPEN' };
    const person = { type: 'user' as const, id: admin.userId };
    const made = async (name: string, actor: typeof person | typeof agent) =>
      (await skills.createSkill({ ...base, actor, name, description: 'Does a thing.', body: 'One.' })).slug;
    const byAgent = await made('By agent', agent);
    const byPerson = await made('By person', person);
    const change = (slug: string, actor: typeof person | typeof agent, body: string) =>
      skills.updateSkill({ ...base, slug, actor, body });
    await change(byPerson, agent, 'Two.');
    await change(byPerson, agent, 'Three.');

    const pending = () =>
      skills.listChangedSkills({ workspaceId, spaceIds: [open], days: 14, authorType: 'agent', untouchedByPeople: true });
    expect((await pending()).map((row) => [row.slug, row.versions, row.number])).toEqual([[byPerson, 2, 3], [byAgent, 1, 1]]);
    await change(byPerson, person, 'Four.');
    expect((await pending()).map((row) => row.slug)).toEqual([byAgent]);

    const everybody = await skills.listChangedSkills({ workspaceId, spaceIds: [open], days: 14 });
    expect(everybody[0]).toMatchObject({ slug: byPerson, versions: 4, number: 4, by: person });
    expect(await skills.listChangedSkills({ workspaceId, spaceIds: [closed], days: 14 })).toEqual([]);
    await skills.deleteSkill({ ...base, slug: byAgent, actor: person });
    expect(await pending()).toEqual([]);
  });
});
