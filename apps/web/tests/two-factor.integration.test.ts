import { createHmac, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as DrizzleOrm from 'drizzle-orm';
import type * as ClewwikiDb from '@clewwiki/db';
import type { Database } from '@clewwiki/db';

import { databaseUrl, prepareTestDatabase } from './helpers/database';
import { createTestAccount } from './helpers/session';
import type { TestAccount } from './helpers/session';

import type * as AuthModule from '@/lib/auth';
import type * as LoginModule from '@/lib/login';
import type * as AccountService from '@/lib/members/account';
import type * as MemberService from '@/lib/members/service';
import type * as TwoFactorService from '@/lib/members/two-factor';

/**
 * Two-step sign-in against a real database: the password alone stops opening
 * the account, a code or a backup code finishes the sign-in, and only somebody
 * who may open the account can switch the second step off for its owner.
 */

const probe = await prepareTestDatabase();

if (!probe.reachable) {
  console.warn(`[integration] skipping two-step suite: ${probe.reason}`);
}

process.env.DATABASE_URL = databaseUrl;
process.env.BETTER_AUTH_SECRET ??= 'integration-test-secret-value-not-used-in-production';
process.env.BETTER_AUTH_URL ??= 'http://localhost:3000';

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

/** What an authenticator app does with the secret (RFC 6238). */
function totp(secret: string, at = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...secret.replace(/=+$/, '')].map((c) => alphabet.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const mac = createHmac('sha1', key).update(counter).digest();
  const offset = (mac[19] ?? 0) & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** Six digits that are not the code now, a moment ago or in a moment. */
function wrongCode(secret: string): string {
  const near = [-60_000, -30_000, 0, 30_000, 60_000].map((shift) => totp(secret, Date.now() + shift));
  return ['000000', '111111', '222222', '333333', '444444', '555555'].find((code) => !near.includes(code)) ?? '666666';
}

describe.skipIf(!probe.reachable)('two-step sign-in', () => {
  let db: Database;
  let schema: typeof ClewwikiDb;
  let drizzle: typeof DrizzleOrm;
  let auth: typeof AuthModule.auth;
  let login: typeof LoginModule;
  let account: typeof AccountService;
  let members: typeof MemberService;
  let two: typeof TwoFactorService;

  const suiteTag = `tf-${randomUUID().slice(0, 8)}`;
  let workspaceId = '';
  let otherWorkspaceId = '';
  let admin: TestAccount;
  let editor: TestAccount;

  const code = async (work: Promise<unknown>): Promise<string> => {
    try {
      await work;
      return 'ok';
    } catch (error) {
      return error instanceof members.MemberError ? error.code : `unexpected: ${String(error)}`;
    }
  };
  const own = (who: TestAccount) => ({ workspaceId, userId: who.userId, headers: new Headers({ cookie: who.cookie }) });
  const cookiesOf = (headers: Headers): string =>
    headers
      .getSetCookie()
      .map((line) => line.split(';')[0] ?? '')
      .filter((pair) => !pair.endsWith('='))
      .join('; ');
  /** Signs in with the password; `cookie` is what the browser would hold afterwards. */
  const password = async (who: TestAccount, cookie = '') => {
    const answer = await auth.api.signInEmail({
      body: { email: who.email, password: who.password },
      headers: new Headers(cookie === '' ? {} : { cookie }),
      returnHeaders: true,
    });
    return { waiting: 'twoFactorRedirect' in answer.response, cookie: cookiesOf(answer.headers) };
  };
  const second = (value: string, cookie: string) =>
    two.completeSecondStep({ code: value, trustDevice: false, headers: new Headers({ cookie }) });
  const setUp = async (who: TestAccount) => {
    const setup = await two.startTwoStep(own(who), who.password);
    // Confirming replaces the session, as it does in the browser.
    await two.confirmTwoStep(own(who), totp(setup.secret));
    const again = await password(who);
    const answer = await auth.api.verifyTOTP({
      body: { code: totp(setup.secret) },
      headers: new Headers({ cookie: again.cookie }),
      returnHeaders: true,
    });
    who.cookie = cookiesOf(answer.headers);
    return setup;
  };
  const actions = async (userId: string): Promise<string[]> =>
    (
      await db
        .select({ action: schema.auditLog.action })
        .from(schema.auditLog)
        .where(drizzle.eq(schema.auditLog.actorId, userId))
    ).map((row) => row.action);
  const fresh = () => {
    login.resetLoginLimits();
    account.passwordChangeLimiter().reset();
    two.resetCodeLimit();
  };

  beforeAll(async () => {
    schema = await import('@clewwiki/db');
    drizzle = await import('drizzle-orm');
    db = schema.getDatabase();
    ({ auth } = await import('@/lib/auth'));
    login = await import('@/lib/login');
    account = await import('@/lib/members/account');
    members = await import('@/lib/members/service');
    two = await import('@/lib/members/two-factor');
    const made = await db
      .insert(schema.workspaces)
      .values([
        { name: `Two ${suiteTag}`, slug: `two-${suiteTag}` },
        { name: `Two other ${suiteTag}`, slug: `two-other-${suiteTag}` },
      ])
      .returning();
    workspaceId = made[0]?.id ?? '';
    otherWorkspaceId = made[1]?.id ?? '';
    admin = await createTestAccount({ db, schema, workspaceId, tag: `${suiteTag}-admin`, role: 'admin' });
    editor = await createTestAccount({ db, schema, workspaceId, tag: `${suiteTag}-editor`, role: 'editor' });
  });

  afterAll(async () => {
    await db.delete(schema.workspaces).where(drizzle.inArray(schema.workspaces.id, [workspaceId, otherWorkspaceId]));
    await db.delete(schema.users).where(drizzle.like(schema.users.email, `%${suiteTag}%`));
    await schema.getDatabaseHandle().sql.end({ timeout: 5 });
  });

  it('starts only for whoever knows the password, and only once a code fits', async () => {
    fresh();
    expect(await code(two.startTwoStep(own(editor), 'not the password at all'))).toBe('currentPassword');
    const setup = await two.startTwoStep(own(editor), editor.password);
    expect(setup.backupCodes).toHaveLength(10);
    expect(await code(two.confirmTwoStep(own(editor), wrongCode(setup.secret)))).toBe('code');
    // Mistyped digits do not use up the tries at the password.
    for (let i = 0; i < 8; i += 1) expect(await code(two.confirmTwoStep(own(editor), wrongCode(setup.secret)))).toBe('code');
    expect((await two.startTwoStep(own(editor), editor.password)).secret).not.toBe(setup.secret);
    // Shown, not confirmed: signing in is as it was, so nobody locks themselves out half-way.
    expect(await two.getTwoStepState(editor.userId)).toEqual({ enabled: false, hasPassword: true });
    expect((await password(editor)).waiting).toBe(false);
  });

  it('stops the password from opening the account by itself, and lets a code finish', async () => {
    fresh();
    const setup = await setUp(editor);
    expect((await two.getTwoStepState(editor.userId)).enabled).toBe(true);

    const attempt = await login.attemptLogin({ email: editor.email, password: editor.password, headers: new Headers() });
    expect(attempt).toEqual({ ok: false, secondStep: true });
    const half = await password(editor);
    expect(half.waiting).toBe(true);
    expect(await auth.api.getSession({ headers: new Headers({ cookie: half.cookie }) })).toBeNull();
    expect(await two.pendingSecondStep(new Headers({ cookie: half.cookie }))).toBe(editor.userId);

    expect(await second(wrongCode(setup.secret), half.cookie)).toEqual({ ok: false, reason: 'code' });
    expect(await second(totp(setup.secret), half.cookie)).toEqual({ ok: true, userId: editor.userId });
    // The half-finished sign-in was used up with it.
    expect(await second(totp(setup.secret), half.cookie)).toEqual({ ok: false, reason: 'expired' });
    expect(await actions(editor.userId)).toEqual(expect.arrayContaining(['two_factor.enabled', 'auth.code_failed']));
  });

  it('takes each backup code once', async () => {
    fresh();
    const [first, next] = await two.renewBackupCodes(own(editor), editor.password);
    expect(await second(` ${first} `, (await password(editor)).cookie)).toEqual({ ok: true, userId: editor.userId });
    expect(await second(first ?? '', (await password(editor)).cookie)).toEqual({ ok: false, reason: 'code' });
    // The hyphen may be left out.
    expect(await second((next ?? '').replace('-', ''), (await password(editor)).cookie)).toEqual({ ok: true, userId: editor.userId });
  });

  it('refuses a code without the password step, and a forged cookie', async () => {
    fresh();
    expect(await second('123456', '')).toEqual({ ok: false, reason: 'expired' });
    const half = await password(editor);
    const forged = half.cookie.replace(/\.[^.;]+(;|$)/, '.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA%3D$1');
    expect(await second('123456', forged)).toEqual({ ok: false, reason: 'expired' });
  });

  it('gives a guesser five codes per sign-in and locks the account after ten', async () => {
    fresh();
    const [row] = await db.select().from(schema.twoFactors).where(drizzle.eq(schema.twoFactors.userId, editor.userId));
    expect(row?.failedVerificationCount).toBe(0);
    const reasons: string[] = [];
    for (let round = 0; round < 2; round += 1) {
      const half = await password(editor);
      for (let i = 0; i < 6; i += 1) {
        const result = await second('nope-nope1', half.cookie);
        reasons.push(result.ok ? 'ok' : result.reason);
      }
    }
    expect(reasons.slice(0, 6)).toEqual(['code', 'code', 'code', 'code', 'code', 'tooMany']);
    expect(await second('nope-nope1', (await password(editor)).cookie)).toEqual({ ok: false, reason: 'locked' });
    await db
      .update(schema.twoFactors)
      .set({ failedVerificationCount: 0, lockedUntil: null })
      .where(drizzle.eq(schema.twoFactors.userId, editor.userId));
  });

  it('remembers a device until the password changes', async () => {
    fresh();
    const [backup] = await two.renewBackupCodes(own(editor), editor.password);
    const half = await password(editor);
    const trusted = await auth.api.verifyBackupCode({
      body: { code: backup ?? '', trustDevice: true },
      headers: new Headers({ cookie: half.cookie }),
      returnHeaders: true,
    });
    const device = cookiesOf(trusted.headers)
      .split('; ')
      .filter((pair) => pair.includes('trust_device'))
      .join('; ');
    expect(device).not.toBe('');
    const again = await password(editor, device);
    expect(again.waiting).toBe(false);
    await account.forgetTrustedDevices(editor.userId);
    const rotated = again.cookie
      .split('; ')
      .filter((pair) => pair.includes('trust_device'))
      .join('; ');
    expect((await password(editor, rotated)).waiting).toBe(true);
  });

  it('is switched off by its owner with the password, or by an administrator', async () => {
    fresh();
    expect(await code(two.stopTwoStep(own(editor), 'not the password at all'))).toBe('currentPassword');
    expect(await code(two.removeTwoStep({ workspaceId, admin: { id: editor.userId }, userId: admin.userId }))).toBe(
      'sharedAccount',
    );
    expect(await code(two.removeTwoStep({ workspaceId: otherWorkspaceId, admin: { id: admin.userId }, userId: editor.userId }))).toBe(
      'notFound',
    );
    expect((await two.getTwoStepState(editor.userId)).enabled).toBe(true);
    await two.removeTwoStep({ workspaceId, admin: { id: admin.userId }, userId: editor.userId });
    expect((await two.getTwoStepState(editor.userId)).enabled).toBe(false);
    expect((await password(editor)).waiting).toBe(false);
    expect(await actions(admin.userId)).toContain('two_factor.removed');

    await setUp(editor);
    await two.stopTwoStep(own(editor), editor.password);
    expect((await password(editor)).waiting).toBe(false);
  });

  it('is switched off from the server for an administrator nobody can help', async () => {
    fresh();
    await setUp(admin);
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ['../../docker/clewwiki.mjs', 'disable-2fa', admin.email],
      { env: { ...process.env, DATABASE_URL: databaseUrl } },
    );
    expect(stdout).toContain('with a password only');
    expect((await password(admin)).waiting).toBe(false);
  });

  it('keeps the library’s own routes closed', async () => {
    for (const path of ['enable', 'disable', 'verify-totp', 'verify-backup-code', 'generate-backup-codes', 'get-totp-uri']) {
      const response = await auth.handler(
        new Request(`http://localhost:3000/api/auth/two-factor/${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', cookie: editor.cookie },
          body: JSON.stringify({ password: editor.password, code: '123456' }),
        }),
      );
      expect(response.status, path).toBe(404);
    }
  });
});
