import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as ClewwikiDb from '@clewwiki/db';
import type { Database } from '@clewwiki/db';
import type * as DrizzleOrm from 'drizzle-orm';

import type * as CustomRoles from '@/lib/members/custom-roles';
import type * as Members from '@/lib/members/service';

import { databaseUrl, prepareTestDatabase } from './helpers/database';
import { createTestAccount } from './helpers/session';
import type { TestAccount } from './helpers/session';

const probe = await prepareTestDatabase();
if (!probe.reachable) console.warn(`[integration] skipping custom roles suite: ${probe.reason}`);

process.env.DATABASE_URL = databaseUrl;
process.env.BETTER_AUTH_SECRET ??= 'integration-test-secret-value-not-used-in-production';
process.env.BETTER_AUTH_URL ??= 'http://localhost:3000';
process.env.AGENT_TOKEN_RATE_LIMIT_MAX ??= '10000';

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const BASE = 'http://localhost:3000';
const NOTHING = { canComment: false, canDelete: false, canCreateSpaces: false, canConnectAgents: false };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type JsonRecord = Record<string, any>;
type Caller = string | TestAccount;
type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
type SpaceKey = 'OPEN' | 'READ';

describe.skipIf(!probe.reachable)('roles an organization names itself', () => {
  let db: Database;
  let schema: typeof ClewwikiDb;
  let drizzle: typeof DrizzleOrm;
  let roles: typeof CustomRoles;
  let members: typeof Members;

  const tag = `cro-${randomUUID().slice(0, 8)}`;
  let workspaceId = '';
  let elsewhereId = '';
  let admin: TestAccount;
  let person: TestAccount;
  const pageIds = {} as Record<SpaceKey, string>;

  async function call(module: string, method: string, caller: Caller, params: Record<string, string>, body?: unknown) {
    const route = (await import(/* @vite-ignore */ `@/app/api/v1/${module}/route`)) as Record<string, Handler>;
    const auth: Record<string, string> =
      typeof caller === 'string' ? { Authorization: `Bearer ${caller}` } : { cookie: caller.cookie, origin: BASE };
    const response = await route[method]!(
      new Request(`${BASE}/api/v1/x`, {
        method,
        headers: { ...auth, 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      { params: Promise.resolve(params) },
    );
    const text = await response.text();
    return { status: response.status, body: text === '' ? {} : (JSON.parse(text) as JsonRecord) };
  }

  const create = (name: string, base: 'editor' | 'viewer', permissions: Partial<typeof NOTHING> = {}) =>
    roles.createCustomRole({ workspaceId, adminId: admin.userId, name, base, permissions: { ...NOTHING, ...permissions } });
  const give = (role: string, permissions?: { canCreateSpaces: boolean; canConnectAgents: boolean }) =>
    members.changeMemberRole({ workspaceId, admin: { id: admin.userId }, userId: person.userId, role, permissions });
  const remove = (roleId: string, replacement: string | null) =>
    roles.deleteCustomRole({ workspaceId, adminId: admin.userId, roleId, replacement });
  const held = async (userId = person.userId) => {
    const [row] = await db
      .select()
      .from(schema.memberships)
      .where(drizzle.and(drizzle.eq(schema.memberships.workspaceId, workspaceId), drizzle.eq(schema.memberships.userId, userId)));
    return row!;
  };
  const code = async (work: Promise<unknown>) =>
    work.then(
      () => 'no error',
      (error: unknown) => (error as { code?: string }).code,
    );
  const newPage = async () =>
    (await call('pages', 'POST', admin, {}, { space: 'OPEN', title: `P ${randomUUID()}`, body: 'Text.', kind: 'technical' })).body
      .page_id as string;
  const comment = (caller: Caller, space: SpaceKey) =>
    call('pages/[id]/comments', 'POST', caller, { id: pageIds[space] }, { body: 'A question.' });

  beforeAll(async () => {
    schema = await import('@clewwiki/db');
    drizzle = await import('drizzle-orm');
    roles = await import('@/lib/members/custom-roles');
    members = await import('@/lib/members/service');
    db = schema.getDatabase();
    const made = await db
      .insert(schema.workspaces)
      .values([
        { name: tag, slug: tag },
        { name: `${tag}-2`, slug: `${tag}-2` },
      ])
      .returning();
    workspaceId = made[0]!.id;
    elsewhereId = made[1]!.id;
    admin = await createTestAccount({ db, schema, workspaceId, role: 'admin', tag: `${tag}-a` });
    person = await createTestAccount({ db, schema, workspaceId, role: 'editor', tag: `${tag}-p` });
    for (const key of ['OPEN', 'READ'] as const) {
      await db.insert(schema.spaces).values({ workspaceId, key, name: key, defaultRole: key === 'READ' ? 'viewer' : 'editor' });
      const page = await call('pages', 'POST', admin, {}, { space: key, title: key, body: 'Text.', kind: 'technical' });
      expect(page.status).toBe(201);
      pageIds[key] = page.body.page_id as string;
    }
  });

  afterAll(async () => {
    if (!workspaceId) return;
    await db.delete(schema.workspaces).where(drizzle.inArray(schema.workspaces.id, [workspaceId, elsewhereId]));
  });

  it('lets a viewer comment and discuss, and still write nothing', async () => {
    const role = await create('Commenter', 'viewer', { canComment: true, canCreateSpaces: true, canDelete: true });
    // What means nothing for a viewer is not stored as if it did.
    expect(role).toMatchObject({ canComment: true, canDelete: false, canCreateSpaces: false });
    await give(role.id);
    expect(await held()).toMatchObject({ role: 'viewer', customRoleId: role.id, canComment: true });

    const opened = await comment(person, 'OPEN');
    expect(opened.status).toBe(201);
    const thread = await call('spaces/[key]/discussions', 'POST', person, { key: 'OPEN' }, { title: 'Which one?', body: 'Asking.' });
    expect(thread.status).toBe(201);
    const discussionId = (thread.body.id ?? thread.body.discussion?.id ?? thread.body.discussion_id) as string;
    expect((await call('discussions/[id]/messages', 'POST', person, { id: discussionId }, { body: 'More.' })).status).toBe(201);

    // Resolving writes a decision page, and that is writing.
    expect((await call('discussions/[id]/resolve', 'POST', person, { id: discussionId }, { decision: 'This one.' })).status).toBe(403);
    expect((await call('pages', 'POST', person, {}, { space: 'OPEN', title: 'x', body: 'x', kind: 'technical' })).status).toBe(403);
    expect((await call('pages/[id]', 'DELETE', person, { id: pageIds.OPEN })).status).toBe(403);
    // Nobody but its editors comments in a space that is read-only for the rest.
    expect((await comment(person, 'READ')).status).toBe(403);
  });

  it('keeps a plain viewer out of comments', async () => {
    await give('viewer');
    expect(await held()).toMatchObject({ role: 'viewer', customRoleId: null, canComment: false });
    expect((await comment(person, 'OPEN')).status).toBe(403);
  });

  it('keeps an editor and their agents from deleting', async () => {
    const role = await create('Author', 'editor', { canConnectAgents: true });
    await give('editor', { canCreateSpaces: false, canConnectAgents: true });
    const { issueAgentToken } = await import('@/lib/agent-tokens');
    const { token } = await issueAgentToken({
      workspaceId,
      name: 'helper',
      scopes: ['identity:read', 'pages:read', 'pages:write', 'pages:delete'],
      spaceIds: null,
      createdBy: person.userId,
    });
    expect((await call('pages/[id]', 'DELETE', token, { id: await newPage() })).status).toBe(200);

    await give(role.id);
    const id = await newPage();
    const refused = await call('pages/[id]', 'DELETE', person, { id });
    expect(refused.status).toBe(403);
    expect(refused.body.error.message).toMatch(/deleting/);
    expect((await call('pages/[id]', 'DELETE', token, { id })).status).toBe(403);
    expect((await call('pages/[id]/move', 'POST', person, { id }, { space: 'READ' })).status).toBe(403);
    // Everything else an editor does is still theirs.
    expect((await call('pages/[id]/archive', 'POST', person, { id })).status).toBe(200);
  });

  it('reaches everybody who holds the role when it changes', async () => {
    const role = await create('Temporary', 'editor');
    await give(role.id);
    await roles.updateCustomRole({
      workspaceId,
      adminId: admin.userId,
      roleId: role.id,
      name: 'Keeper',
      permissions: { ...NOTHING, canDelete: true, canCreateSpaces: true },
    });
    expect(await held()).toMatchObject({ canDelete: true, canCreateSpaces: true, canConnectAgents: false });
    expect((await call('pages/[id]', 'DELETE', person, { id: await newPage() })).status).toBe(200);
    expect((await roles.listCustomRoles(workspaceId)).find((row) => row.id === role.id)).toMatchObject({ name: 'Keeper', members: 1 });
  });

  it('takes the permissions of a named role away with the role', async () => {
    const role = await create('Founder', 'editor', { canCreateSpaces: true, canConnectAgents: true });
    await give(role.id);
    await give('editor');
    expect(await held()).toMatchObject({ customRoleId: null, canCreateSpaces: false, canConnectAgents: false, canDelete: true });
  });

  it('asks for a replacement before it deletes a role in use', async () => {
    const role = await create('Leaving', 'viewer', { canComment: true });
    await give(role.id);
    const { token } = await members.createInvitation({
      workspaceId,
      admin: { id: admin.userId },
      email: `${tag}-invited@example.com`,
      role: role.id,
    });
    expect(await code(remove(role.id, null))).toBe('roleReplacement');
    expect(await code(remove(role.id, 'admin'))).toBe('roleReplacement');
    expect(await code(remove(role.id, role.id))).toBe('roleReplacement');
    await remove(role.id, 'viewer');
    expect(await held()).toMatchObject({ role: 'viewer', customRoleId: null, canComment: false });

    const joined = await members.acceptInvitation({ token, name: 'Ada', password: 'a-long-enough-password' });
    expect(await held(joined.userId)).toMatchObject({ role: 'viewer', customRoleId: null, canComment: false });
  });

  it('gives an invited person the role they were invited to, as it is when they join', async () => {
    const role = await create('Guest author', 'editor', { canDelete: true });
    const { token } = await members.createInvitation({
      workspaceId,
      admin: { id: admin.userId },
      email: `${tag}-guest@example.com`,
      role: role.id,
    });
    await roles.updateCustomRole({ workspaceId, adminId: admin.userId, roleId: role.id, name: role.name, permissions: NOTHING });
    const joined = await members.acceptInvitation({ token, name: 'Grace', password: 'a-long-enough-password' });
    expect(await held(joined.userId)).toMatchObject({ role: 'editor', customRoleId: role.id, canDelete: false });
  });

  it('refuses names that are taken, roles of another organization, and the last administrator', async () => {
    expect(await code(create('  commenter ', 'viewer'))).toBe('roleTaken');
    expect(await code(create('Administrator', 'viewer'))).toBe('roleTaken');
    expect(await code(create('   ', 'viewer'))).toBe('roleName');

    const foreign = await roles.createCustomRole({
      workspaceId: elsewhereId,
      adminId: admin.userId,
      name: 'Commenter',
      base: 'viewer',
      permissions: NOTHING,
    });
    expect(await code(give(foreign.id))).toBe('roleGone');
    expect(await code(remove(foreign.id, null))).toBe('roleGone');

    const mine = (await roles.listCustomRoles(workspaceId))[0]!;
    expect(
      await code(members.changeMemberRole({ workspaceId, admin: { id: admin.userId }, userId: admin.userId, role: mine.id })),
    ).toBe('lastAdmin');
  });

  it('stops at ten', async () => {
    const have = (await roles.listCustomRoles(workspaceId)).length;
    for (let index = have; index < roles.MAX_CUSTOM_ROLES; index += 1) await create(`Role ${index}`, 'viewer');
    expect(await code(create('One more', 'viewer'))).toBe('roleLimit');
  });
});
