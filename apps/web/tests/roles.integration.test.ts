import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ClewwikiDb from '@clewwiki/db';
import type { Database } from '@clewwiki/db';
import type * as DrizzleOrm from 'drizzle-orm';

import { databaseUrl, prepareTestDatabase } from './helpers/database';
import { createTestAccount } from './helpers/session';
import type { TestAccount } from './helpers/session';

const probe = await prepareTestDatabase();
if (!probe.reachable) console.warn(`[integration] skipping roles suite: ${probe.reason}`);

process.env.DATABASE_URL = databaseUrl;
process.env.BETTER_AUTH_SECRET ??= 'integration-test-secret-value-not-used-in-production';
process.env.BETTER_AUTH_URL ??= 'http://localhost:3000';
process.env.AGENT_TOKEN_RATE_LIMIT_MAX ??= '10000';

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const BASE = 'http://localhost:3000';
const ALL_SCOPES = ['identity:read', 'pages:read', 'pages:write', 'pages:delete', 'spaces:create', 'audit:read'];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type JsonRecord = Record<string, any>;
type Caller = string | TestAccount;
type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
type SpaceKey = 'OPEN' | 'READ' | 'CLOSED';

describe.skipIf(!probe.reachable)('roles, spaces and the agents of a person', () => {
  let db: Database;
  let schema: typeof ClewwikiDb;
  let drizzle: typeof DrizzleOrm;

  const tag = `rol-${randomUUID().slice(0, 8)}`;
  let workspaceId = '';
  let admin: TestAccount;
  let writer: TestAccount;
  let reader: TestAccount;
  /** `OPEN` everybody writes in, `READ` everybody reads, `CLOSED` nobody unlisted sees. */
  const spaceIds = {} as Record<SpaceKey, string>;
  const pageIds = {} as Record<SpaceKey, string>;

  async function call(
    module: string,
    method: Method,
    caller: Caller,
    params: Record<string, string> = {},
    body?: unknown,
    query = '',
  ): Promise<{ status: number; body: JsonRecord }> {
    const route = (await import(/* @vite-ignore */ `@/app/api/v1/${module}/route`)) as Record<string, Handler>;
    const headers: Record<string, string> =
      typeof caller === 'string'
        ? { Authorization: `Bearer ${caller}` }
        : { cookie: caller.cookie, origin: BASE, 'Content-Type': 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await route[method]!(
      new Request(`${BASE}/api/v1/x${query}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      { params: Promise.resolve(params) },
    );
    const text = await response.text();
    return { status: response.status, body: text === '' ? {} : (JSON.parse(text) as JsonRecord) };
  }

  const createPage = (caller: Caller, space: string) =>
    call('pages', 'POST', caller, {}, { space, title: `P ${randomUUID()}`, body: 'Text.', kind: 'technical' });
  const readPage = (caller: Caller, space: SpaceKey) => call('pages/[id]', 'GET', caller, { id: pageIds[space] });

  async function issue(owner: TestAccount, scopes = ALL_SCOPES, limit: string[] | null = null) {
    const { issueAgentToken } = await import('@/lib/agent-tokens');
    return issueAgentToken({ workspaceId, name: `t-${randomUUID().slice(0, 6)}`, scopes, spaceIds: limit, createdBy: owner.userId });
  }

  async function setMember(
    person: TestAccount,
    values: Partial<{ role: 'admin' | 'editor' | 'viewer'; canCreateSpaces: boolean; canConnectAgents: boolean }>,
  ) {
    await db
      .update(schema.memberships)
      .set(values)
      .where(
        drizzle.and(
          drizzle.eq(schema.memberships.workspaceId, workspaceId),
          drizzle.eq(schema.memberships.userId, person.userId),
        ),
      );
  }

  const list = (space: SpaceKey, members: Array<[TestAccount, 'admin' | 'editor' | 'viewer']>, caller: Caller = admin) =>
    call('spaces/[key]/members', 'PUT', caller, { key: space }, {
      members: members.map(([person, role]) => ({ user_id: person.userId, role })),
    });

  beforeAll(async () => {
    schema = await import('@clewwiki/db');
    drizzle = await import('drizzle-orm');
    db = schema.getDatabase();
    const [workspace] = await db.insert(schema.workspaces).values({ name: tag, slug: tag }).returning();
    workspaceId = workspace!.id;
    admin = await createTestAccount({ db, schema, workspaceId, role: 'admin', tag: `${tag}-a` });
    writer = await createTestAccount({ db, schema, workspaceId, role: 'editor', tag: `${tag}-w` });
    reader = await createTestAccount({ db, schema, workspaceId, role: 'viewer', tag: `${tag}-r` });

    for (const key of ['OPEN', 'READ', 'CLOSED'] as const) {
      const [space] = await db
        .insert(schema.spaces)
        .values({
          workspaceId,
          key,
          name: key,
          restricted: key === 'CLOSED',
          defaultRole: key === 'READ' ? 'viewer' : 'editor',
        })
        .returning();
      spaceIds[key] = space!.id;
      const page = await createPage(admin, key);
      expect(page.status).toBe(201);
      pageIds[key] = page.body.page_id as string;
    }
  });

  beforeEach(async () => {
    if (!workspaceId) return;
    await db.delete(schema.spaceMembers).where(drizzle.eq(schema.spaceMembers.workspaceId, workspaceId));
    await setMember(admin, { role: 'admin' });
    await setMember(writer, { role: 'editor', canCreateSpaces: false, canConnectAgents: false });
    await setMember(reader, { role: 'viewer', canCreateSpaces: false, canConnectAgents: false });
  });

  afterAll(async () => {
    if (!workspaceId) return;
    await db.delete(schema.workspaces).where(drizzle.eq(schema.workspaces.id, workspaceId));
    await db
      .delete(schema.users)
      .where(drizzle.inArray(schema.users.id, [admin.userId, writer.userId, reader.userId]));
  });

  describe('a person in a space', () => {
    it('gets what the space gives everybody', async () => {
      expect((await createPage(writer, 'OPEN')).status).toBe(201);
      expect((await readPage(writer, 'READ')).status).toBe(200);
      const refused = await createPage(writer, 'READ');
      expect(refused.status).toBe(403);
      expect(refused.body.error.message).toContain('read-only');
      expect((await createPage(writer, 'CLOSED')).status).toBe(404);
      expect((await readPage(writer, 'CLOSED')).status).toBe(404);
    });

    it('is refused every kind of write to a page they only read', async () => {
      const id = pageIds.READ;
      const page = await readPage(writer, 'READ');
      const attempts = await Promise.all([
        call('pages/[id]', 'PATCH', writer, { id }, { title: 'x', base_content_hash: page.body.content_hash }),
        call('pages/[id]', 'DELETE', writer, { id }),
        call('pages/[id]/comments', 'POST', writer, { id }, { body: 'hello' }),
        call('pages/[id]/claims', 'POST', writer, { id }, {}),
        call('pages/[id]/move', 'POST', writer, { id }, { space: 'OPEN' }),
        call('pages/[id]/review', 'POST', writer, { id }, { decision: 'accept', version: 1 }),
        call('spaces/[key]/discussions', 'POST', writer, { key: 'READ' }, { title: 'x', body: 'y' }),
        call('spaces/[key]/skills', 'POST', writer, { key: 'READ' }, { name: 'x-skill', description: 'x', body: 'y' }),
      ]);
      for (const [index, attempt] of attempts.entries()) {
        expect([403, 404], `attempt ${index}: ${JSON.stringify(attempt.body)}`).toContain(attempt.status);
      }
      expect((await readPage(writer, 'READ')).body.version).toBe(page.body.version);
    });

    it('cannot move a page out of a space they write to into one they only read', async () => {
      const page = await createPage(writer, 'OPEN');
      const moved = await call('pages/[id]/move', 'POST', writer, { id: page.body.page_id }, { space: 'READ' });
      expect(moved.status).toBe(403);
    });

    it('gets more, or less, when they are named', async () => {
      expect((await list('READ', [[writer, 'editor']])).status).toBe(200);
      expect((await createPage(writer, 'READ')).status).toBe(201);
      expect((await list('OPEN', [[writer, 'viewer']])).status).toBe(200);
      expect((await createPage(writer, 'OPEN')).status).toBe(403);
      expect((await list('CLOSED', [[writer, 'viewer']])).status).toBe(200);
      expect((await readPage(writer, 'CLOSED')).status).toBe(200);
      expect((await createPage(writer, 'CLOSED')).status).toBe(403);
    });

    it('never writes as a reader of the workspace, whatever a space says', async () => {
      await list('OPEN', [[reader, 'admin']]);
      expect((await createPage(reader, 'OPEN')).status).toBe(403);
      expect((await call('spaces/[key]', 'PATCH', reader, { key: 'OPEN' }, { name: 'Mine' })).status).toBe(403);
      expect((await list('OPEN', [[reader, 'admin']], reader)).status).toBe(403);
    });

    it('keeps the role of somebody listed again without one', async () => {
      await list('READ', [[writer, 'viewer']]);
      const again = await call('spaces/[key]/members', 'PUT', admin, { key: 'READ' }, { user_ids: [writer.userId] });
      expect(again.body.members[0].role).toBe('viewer');
    });
  });

  describe('somebody who runs a space', () => {
    it('changes that space, and no other', async () => {
      await list('OPEN', [[writer, 'admin']]);
      const renamed = await call('spaces/[key]', 'PATCH', writer, { key: 'OPEN' }, { description: 'Ours' });
      expect(renamed.status).toBe(200);
      expect(renamed.body).not.toHaveProperty('repository');
      expect((await call('spaces/[key]', 'PATCH', writer, { key: 'READ' }, { name: 'x' })).status).toBe(403);
      expect((await call('spaces/[key]', 'PATCH', writer, { key: 'CLOSED' }, { name: 'x' })).status).toBe(404);
      expect((await call('spaces/[key]/archive', 'POST', writer, { key: 'READ' })).status).toBe(403);
      expect((await list('READ', [[writer, 'admin']], writer)).status).toBe(403);
    });

    it('cannot point it at a repository, which is reached with the instance’s credentials', async () => {
      await list('OPEN', [[writer, 'admin']]);
      const linked = await call('spaces/[key]', 'PATCH', writer, { key: 'OPEN' }, {
        repository: { url: 'https://git.example.com/a/b', default_ref: 'main' },
      });
      expect(linked.status).toBe(403);
    });

    it('names only people of this workspace', async () => {
      await list('OPEN', [[writer, 'admin']]);
      const body = { members: [{ user_id: 'somebody-else', role: 'editor' }] };
      expect((await call('spaces/[key]/members', 'PUT', writer, { key: 'OPEN' }, body)).status).toBe(400);
    });

    it('may not be an agent, whoever it belongs to', async () => {
      const { token } = await issue(admin);
      expect((await call('spaces/[key]', 'PATCH', token, { key: 'OPEN' }, { name: 'x' })).status).toBe(403);
      expect((await call('spaces/[key]/members', 'GET', token, { key: 'OPEN' })).status).toBe(403);
      expect((await call('spaces/[key]/archive', 'POST', token, { key: 'OPEN' })).status).toBe(403);
    });
  });

  describe('creating spaces', () => {
    const newKey = () => `N${randomUUID().replace(/-/g, '').slice(0, 7).toUpperCase()}`;
    const create = (caller: Caller, key = newKey()) => call('spaces', 'POST', caller, {}, { key, name: key });

    it('takes a permission an administrator gives, and makes the person run the space', async () => {
      expect((await create(writer)).status).toBe(403);
      await setMember(writer, { canCreateSpaces: true });
      const made = await create(writer);
      expect(made.status).toBe(201);
      expect(made.body.restricted).toBe(false);
      expect((await call('spaces/[key]', 'PATCH', writer, { key: made.body.key }, { name: 'Renamed' })).status).toBe(200);
      await setMember(reader, { canCreateSpaces: true });
      expect((await create(reader)).status).toBe(403);
    });

    it('takes the scope and the owner’s permission together from an agent', async () => {
      await setMember(writer, { canConnectAgents: true });
      const able = await issue(writer);
      expect((await create(able.token)).status).toBe(403);
      await setMember(writer, { canCreateSpaces: true });
      const unable = await issue(writer, ['pages:read', 'pages:write']);
      expect((await create(unable.token)).status).toBe(403);
      const limited = await issue(writer, ALL_SCOPES, [spaceIds.OPEN]);
      expect((await create(limited.token)).status).toBe(403);

      const made = await create(able.token);
      expect(made.status).toBe(201);
      expect(made.body.restricted).toBe(true);
      expect((await createPage(able.token, made.body.key)).status).toBe(201);
      expect((await call('spaces/[key]', 'GET', writer, { key: made.body.key })).status).toBe(200);
      expect((await call('spaces/[key]', 'GET', reader, { key: made.body.key })).status).toBe(404);
      expect((await call('spaces/[key]', 'PATCH', writer, { key: made.body.key }, { restricted: false })).status).toBe(200);
    });

    it('stops the agents of one person at the limit, even when they ask at once', async () => {
      const { MAX_AGENT_SPACES } = await import('@/lib/spaces/service');
      const owner = await createTestAccount({ db, schema, workspaceId, role: 'editor', tag: `${tag}-q` });
      await setMember(owner, { canCreateSpaces: true, canConnectAgents: true });
      const tokens = [(await issue(owner)).token, (await issue(owner)).token];
      const results = await Promise.all(
        Array.from({ length: MAX_AGENT_SPACES + 3 }, (_, index) => create(tokens[index % 2]!)),
      );
      expect(results.filter((result) => result.status === 201)).toHaveLength(MAX_AGENT_SPACES);
      expect(results.filter((result) => result.status === 409)).toHaveLength(3);
      // The person is not held to what their agents are held to.
      expect((await create(owner)).status).toBe(201);
      await db.delete(schema.users).where(drizzle.eq(schema.users.id, owner.userId));
    });
  });

  describe('an agent and the person it belongs to', () => {
    it('never does more than its person can, in any space', async () => {
      await setMember(writer, { canConnectAgents: true });
      await setMember(reader, { canConnectAgents: true });
      await list('CLOSED', [[writer, 'viewer']]);
      for (const person of [admin, writer, reader]) {
        const { token } = await issue(person);
        for (const space of ['OPEN', 'READ', 'CLOSED'] as const) {
          const [personReads, agentReads] = [await readPage(person, space), await readPage(token, space)];
          expect(agentReads.status, `${space} read`).toBe(personReads.status);
          const [personWrites, agentWrites] = [await createPage(person, space), await createPage(token, space)];
          expect(agentWrites.status < 300, `${space} write`).toBe(personWrites.status < 300);
        }
      }
    });

    it('is held to a smaller role from the next request on', async () => {
      const { token } = await issue(admin);
      expect((await readPage(token, 'CLOSED')).status).toBe(200);
      expect((await call('audit', 'GET', token)).status).toBe(200);
      await setMember(admin, { role: 'editor', canConnectAgents: true });
      expect((await readPage(token, 'CLOSED')).status).toBe(404);
      expect((await call('audit', 'GET', token)).status).toBe(403);
      expect((await createPage(token, 'OPEN')).status).toBe(201);
      await setMember(admin, { role: 'viewer' });
      expect((await createPage(token, 'OPEN')).status).toBe(403);
      expect((await readPage(token, 'OPEN')).status).toBe(200);
    });

    it('stops when its person may no longer connect agents, and says why', async () => {
      await setMember(writer, { canConnectAgents: true });
      const { token } = await issue(writer);
      expect((await readPage(token, 'OPEN')).status).toBe(200);
      await setMember(writer, { canConnectAgents: false });
      const refused = await readPage(token, 'OPEN');
      expect(refused.status).toBe(401);
      expect(refused.body.error.message).toContain('may no longer connect agents');
    });

    it('dies with the account, and an administrator can take it over without widening it', async () => {
      const { removeMember } = await import('@/lib/members/service');
      const { takeOverAgentToken } = await import('@/lib/agent-tokens');
      const leaver = await createTestAccount({ db, schema, workspaceId, role: 'editor', tag: `${tag}-l` });
      await setMember(leaver, { canConnectAgents: true });
      const { token, record } = await issue(leaver);
      expect((await readPage(token, 'OPEN')).status).toBe(200);

      await removeMember({ workspaceId, admin: { id: admin.userId }, userId: leaver.userId });
      const dead = await readPage(token, 'OPEN');
      expect(dead.status).toBe(401);
      expect(dead.body.error.message).toContain('no longer in the organization');

      expect(await takeOverAgentToken(workspaceId, record.id, admin.userId)).toMatchObject({ limited: true });
      expect((await readPage(token, 'OPEN')).status).toBe(200);
      expect((await readPage(token, 'CLOSED')).status).toBe(404);
      expect(await takeOverAgentToken(randomUUID(), record.id, admin.userId)).toBeNull();
    });

    it('does not get back a space its person had lost when an administrator takes it over', async () => {
      const { takeOverAgentToken } = await import('@/lib/agent-tokens');
      const member = await createTestAccount({ db, schema, workspaceId, role: 'editor', tag: `${tag}-m` });
      await setMember(member, { canConnectAgents: true });
      const { token, record } = await issue(member);
      const all = await db
        .select({ id: schema.spaces.id, key: schema.spaces.key })
        .from(schema.spaces)
        .where(drizzle.eq(schema.spaces.workspaceId, workspaceId));
      await db.update(schema.agentTokens).set({ spaceIds: all.map((space) => space.id) }).where(drizzle.eq(schema.agentTokens.id, record.id));
      expect((await readPage(token, 'CLOSED')).status).toBe(404);
      await takeOverAgentToken(workspaceId, record.id, admin.userId);
      expect((await readPage(token, 'OPEN')).status).toBe(200);
      expect((await readPage(token, 'CLOSED')).status).toBe(404);
    });

    it('does not write where its person could only read when an administrator takes it over', async () => {
      const { takeOverAgentToken } = await import('@/lib/agent-tokens');
      const member = await createTestAccount({ db, schema, workspaceId, role: 'editor', tag: `${tag}-n` });
      await setMember(member, { canConnectAgents: true });
      const { token, record } = await issue(member, ALL_SCOPES);
      expect((await createPage(token, 'READ')).status).toBe(403);
      const all = await db.select({ id: schema.spaces.id }).from(schema.spaces).where(drizzle.eq(schema.spaces.workspaceId, workspaceId));
      await db.update(schema.agentTokens).set({ spaceIds: all.map((space) => space.id) }).where(drizzle.eq(schema.agentTokens.id, record.id));
      await takeOverAgentToken(workspaceId, record.id, admin.userId);
      expect((await createPage(token, 'READ')).status).not.toBe(201);
      expect((await createPage(token, 'OPEN')).status).toBe(201);
      const [row] = await db.select().from(schema.agentTokens).where(drizzle.eq(schema.agentTokens.id, record.id));
      expect(row!.scopes).not.toContain('audit:read');
    });

    it('leaves a token from before owners as it was, without the new scope', async () => {
      const { token, record } = await issue(writer, ALL_SCOPES);
      await db
        .update(schema.agentTokens)
        .set({ binding: 'standalone', ownerId: null })
        .where(drizzle.eq(schema.agentTokens.id, record.id));
      expect((await readPage(token, 'CLOSED')).status).toBe(200);
      expect((await createPage(token, 'READ')).status).toBe(201);
      expect((await call('spaces', 'POST', token, {}, { key: 'OLDTOK', name: 'x' })).status).toBe(403);
    });

    it('tells an agent up front where it can write', async () => {
      await setMember(writer, { canConnectAgents: true });
      const { token } = await issue(writer);
      const spaces = await call('spaces', 'GET', token);
      const canWrite = Object.fromEntries(spaces.body.spaces.map((space: JsonRecord) => [space.key, space.can_write]));
      expect(canWrite).toMatchObject({ OPEN: true, READ: false });
      expect(canWrite).not.toHaveProperty('CLOSED');
      const me = await call('me', 'GET', token);
      expect(me.body.space_access.can_create).toBe(false);
    });
  });

  describe('changing a member', () => {
    const change = async (person: TestAccount, role: 'admin' | 'editor' | 'viewer', permissions?: { canCreateSpaces: boolean; canConnectAgents: boolean }) => {
      const { changeMemberRole } = await import('@/lib/members/service');
      await changeMemberRole({ workspaceId, admin: { id: admin.userId }, userId: person.userId, role, permissions });
      const [row] = await db
        .select()
        .from(schema.memberships)
        .where(
          drizzle.and(
            drizzle.eq(schema.memberships.workspaceId, workspaceId),
            drizzle.eq(schema.memberships.userId, person.userId),
          ),
        );
      return row!;
    };

    it('records who was let do what', async () => {
      const row = await change(writer, 'editor', { canCreateSpaces: true, canConnectAgents: false });
      expect(row).toMatchObject({ role: 'editor', canCreateSpaces: true, canConnectAgents: false });
      const entries = await db
        .select()
        .from(schema.auditLog)
        .where(
          drizzle.and(
            drizzle.eq(schema.auditLog.workspaceId, workspaceId),
            drizzle.eq(schema.auditLog.action, 'member.permissions_changed'),
          ),
        );
      expect(entries.at(-1)?.metadata).toMatchObject({ create_spaces: { from: false, to: true } });
    });

    it('keeps the agents of an administrator who steps down, held to the smaller role', async () => {
      await setMember(writer, { role: 'admin' });
      const { token, record } = await issue(writer);
      expect((await change(writer, 'editor')).canConnectAgents).toBe(true);
      expect((await createPage(token, 'OPEN')).status).toBe(201);
      expect((await readPage(token, 'CLOSED')).status).toBe(404);
      await db.delete(schema.agentTokens).where(drizzle.eq(schema.agentTokens.id, record.id));
    });

    it('does not leave the workspace without an administrator', async () => {
      await expect(change(admin, 'editor')).rejects.toMatchObject({ code: 'lastAdmin' });
      await expect(change(admin, 'admin')).resolves.toMatchObject({ role: 'admin' });
    });
  });
});
