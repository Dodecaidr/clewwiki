import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as ClewwikiDb from '@clewwiki/db';
import type { Database } from '@clewwiki/db';
import type * as DrizzleOrm from 'drizzle-orm';

import { databaseUrl, prepareTestDatabase } from './helpers/database';
import { createTestAccount } from './helpers/session';
import type { TestAccount } from './helpers/session';

const probe = await prepareTestDatabase();
if (!probe.reachable) console.warn(`[integration] skipping two-step rule suite: ${probe.reason}`);

process.env.DATABASE_URL = databaseUrl;
process.env.BETTER_AUTH_SECRET ??= 'integration-test-secret-value-not-used-in-production';
process.env.BETTER_AUTH_URL ??= 'http://localhost:3000';

const request = { cookie: '' };
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ cookie: request.cookie }),
  cookies: async () => ({ get: () => undefined, set: () => undefined, getAll: () => [] }),
}));

const closed = vi.hoisted(() => [] as Array<[string | null, string]>);
vi.mock('@/lib/collab/rooms', () => ({
  disconnectUser: async (workspace: string | null, user: string) => void closed.push([workspace, user]),
}));

describe.skipIf(!probe.reachable)('an organization that asks for a second step', () => {
  let db: Database;
  let schema: typeof ClewwikiDb;
  let drizzle: typeof DrizzleOrm;
  const tag = `rule-${randomUUID().slice(0, 8)}`;
  let workspaceId = '';
  let admin: TestAccount;
  let member: TestAccount;

  const enrol = (userId: string, enabled: boolean) =>
    db.update(schema.users).set({ twoFactorEnabled: enabled }).where(drizzle.eq(schema.users.id, userId));
  const rest = async (who: TestAccount) => {
    const { GET } = await import('@/app/api/v1/spaces/route');
    const response = await GET(new Request('http://localhost:3000/api/v1/spaces', { headers: { cookie: who.cookie } }));
    return { status: response.status, body: (await response.json()) as { error?: { code: string } } };
  };
  const page = async (who: TestAccount) => {
    const { getAccountSession, getSessionContext } = await import('@/lib/session');
    request.cookie = who.cookie;
    return { member: (await getSessionContext()) !== null, account: (await getAccountSession()) !== null };
  };
  const setRule = async (required: boolean) => {
    const { setTwoStepRule } = await import('@/lib/members/two-step-rule');
    await setTwoStepRule({ workspaceId, adminId: admin.userId, required });
  };

  beforeAll(async () => {
    schema = await import('@clewwiki/db');
    drizzle = await import('drizzle-orm');
    db = schema.getDatabase();
    const [workspace] = await db.insert(schema.workspaces).values({ name: tag, slug: tag }).returning({ id: schema.workspaces.id });
    workspaceId = workspace!.id;
    admin = await createTestAccount({ db, schema, workspaceId, role: 'admin', tag });
    member = await createTestAccount({ db, schema, workspaceId, role: 'editor', tag });
  });

  afterEach(() => {
    delete process.env.PASSWORD_SIGN_IN;
    delete process.env.OIDC_ISSUER;
  });

  afterAll(async () => {
    await db.delete(schema.workspaces).where(drizzle.eq(schema.workspaces.id, workspaceId));
    await db.delete(schema.users).where(drizzle.inArray(schema.users.id, [admin.userId, member.userId]));
  });

  it('is switched on only by somebody who meets it', async () => {
    await expect(setRule(true)).rejects.toMatchObject({ code: 'ownTwoStep' });
    expect((await rest(member)).status).toBe(200);
    await enrol(admin.userId, true);
    await setRule(true);
    // Editors that are open are closed for those it shuts out, and for nobody else.
    expect(closed).toEqual([[workspaceId, member.userId]]);
    expect((await rest(admin)).status).toBe(200);
  });

  it('closes pages and REST to an open session without the second step, and nothing else', async () => {
    const refused = await rest(member);
    expect(refused.status).toBe(403);
    expect(refused.body.error?.code).toBe('two_step_required');
    expect(await page(member)).toEqual({ member: false, account: true });

    const { authorizeImportRequest } = await import('@/lib/imports/auth');
    const imported = await authorizeImportRequest(
      new Request('http://localhost:3000/api/v1/imports', { headers: { cookie: member.cookie } }),
    );
    expect(imported.ok ? 200 : imported.response.status).toBe(403);
    const { awaitsTwoStep } = await import('@/lib/session');
    expect(await awaitsTwoStep()).toBe(true);

    const { countWithoutTwoStep } = await import('@/lib/members/two-step-rule');
    expect(await countWithoutTwoStep(workspaceId)).toBe(1);

    await enrol(member.userId, true);
    expect((await rest(member)).status).toBe(200);
    expect(await page(member)).toEqual({ member: true, account: true });
    await enrol(member.userId, false);
  });

  it('does not ask somebody who has no password', async () => {
    const own = drizzle.and(drizzle.eq(schema.accounts.userId, member.userId), drizzle.eq(schema.accounts.providerId, 'credential'));
    await db.update(schema.accounts).set({ providerId: 'oidc' }).where(own);
    expect((await rest(member)).status).toBe(200);
    await db.update(schema.accounts).set({ providerId: 'credential' }).where(drizzle.eq(schema.accounts.userId, member.userId));
    expect((await rest(member)).status).toBe(403);
    await setRule(false);
    expect((await rest(member)).status).toBe(200);
  });

  it('refuses a right password where passwords are switched off', async () => {
    const { attemptLogin } = await import('@/lib/login');
    const input = { email: member.email, password: member.password, headers: new Headers() };
    expect((await attemptLogin(input)).ok).toBe(true);
    process.env.PASSWORD_SIGN_IN = 'off';
    process.env.OIDC_ISSUER = 'https://id.example.com';
    expect(await attemptLogin(input)).toEqual({ ok: false });
  });
});
