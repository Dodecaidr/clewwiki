import 'server-only';

import { and, eq, gt } from 'drizzle-orm';
import { accounts, memberships, twoFactors, users, verifications } from '@clewwiki/db';

import { recordAudit } from '../audit';
import { auth } from '../auth';
import { clientKey, resolveClientAddress } from '../client-address';
import { getDatabase } from '../db';
import { TokenBucketRateLimiter } from '../rate-limit';
import { forgetTrustedDevices, mayResetAccount, passwordChangeLimiter } from './account';
import type { OwnAccount } from './account';
import { MemberError } from './service';
import type { Admin } from './service';
import { getDefaultWorkspace, getMembershipForUser } from '../workspace';

/**
 * Signing in with a second step: after the password, a six-digit code from an
 * authenticator app, or one of ten backup codes that each work once.
 *
 * Setting it up, replacing the codes and turning it off all ask for the
 * password again, because an open session is not proof of who sits at it. The
 * library keeps the secret, checks the codes and locks an account after ten
 * wrong ones in a row; what is here is who may do what, the limits in front of
 * the password, and the audit log.
 */

export interface TwoStepSetup {
  /** What the QR code holds; authenticator apps on this device open it directly. */
  uri: string;
  /** The same secret, for typing in. */
  secret: string;
  backupCodes: string[];
}

export interface TwoStepState {
  enabled: boolean;
  /** Without one the account signs in through the provider, which asks for its own second step. */
  hasPassword: boolean;
}

export async function getTwoStepState(userId: string): Promise<TwoStepState> {
  const [row] = await getDatabase()
    .select({ enabled: users.twoFactorEnabled, account: accounts.id })
    .from(users)
    .leftJoin(accounts, and(eq(accounts.userId, users.id), eq(accounts.providerId, 'credential')))
    .where(eq(users.id, userId))
    .limit(1);
  return { enabled: row?.enabled ?? false, hasPassword: Boolean(row?.account) };
}

function spendPasswordAttempt(userId: string): void {
  if (!passwordChangeLimiter().consume(userId).allowed) throw new MemberError('rateLimited');
}

/** A wrong password is the caller's to correct; anything else is ours, and is not reported as one. */
function passwordError(error: unknown): unknown {
  return errorCode(error) === 'INVALID_PASSWORD' ? new MemberError('currentPassword') : error;
}

async function audit(account: Pick<OwnAccount, 'workspaceId' | 'userId'>, action: string): Promise<void> {
  await recordAudit({
    workspaceId: account.workspaceId,
    actorType: 'user',
    actorId: account.userId,
    action,
    target: account.userId,
    metadata: {},
  });
}

/** Makes the secret and the backup codes. Nothing changes until a code is confirmed. */
export async function startTwoStep(account: OwnAccount, password: string): Promise<TwoStepSetup> {
  spendPasswordAttempt(account.userId);
  try {
    const made = await auth.api.enableTwoFactor({ body: { password, method: 'totp' }, headers: account.headers });
    if (made.method !== 'totp') throw new Error('unexpected method');
    return {
      uri: made.totpURI,
      secret: new URL(made.totpURI).searchParams.get('secret') ?? '',
      backupCodes: made.backupCodes,
    };
  } catch (error) {
    throw passwordError(error);
  }
}

/** A code from the app proves it holds the secret; from here on signing in asks for one. */
export async function confirmTwoStep(account: OwnAccount, code: string): Promise<void> {
  // Not the password's allowance: a few mistyped digits would use that up. There
  // is nothing to guess here either, the secret has just been shown.
  globalThis.__clewwikiConfirmLimiter ??= new TokenBucketRateLimiter(10, 15 * 60);
  if (!globalThis.__clewwikiConfirmLimiter.consume(account.userId).allowed) throw new MemberError('rateLimited');
  try {
    await auth.api.verifyTOTP({ body: { code: digits(code) }, headers: account.headers });
  } catch (error) {
    throw errorCode(error) === 'INVALID_CODE' ? new MemberError('code') : error;
  }
  await audit(account, 'two_factor.enabled');
}

export async function stopTwoStep(account: OwnAccount, password: string): Promise<void> {
  spendPasswordAttempt(account.userId);
  try {
    await auth.api.disableTwoFactor({ body: { password }, headers: account.headers });
  } catch (error) {
    throw passwordError(error);
  }
  await forgetTrustedDevices(account.userId);
  await audit(account, 'two_factor.disabled');
}

/** Ten new codes; the old ones stop working. */
export async function renewBackupCodes(account: OwnAccount, password: string): Promise<string[]> {
  spendPasswordAttempt(account.userId);
  let codes: string[];
  try {
    codes = (await auth.api.generateBackupCodes({ body: { password }, headers: account.headers })).backupCodes;
  } catch (error) {
    throw passwordError(error);
  }
  await audit(account, 'two_factor.codes_renewed');
  return codes;
}

/**
 * For a member who lost the phone and the codes. The same rule as a reset
 * link: only an administrator who may open the whole account.
 */
export async function removeTwoStep(input: { workspaceId: string; admin: Admin; userId: string }): Promise<void> {
  await getDatabase().transaction(async (tx) => {
    const [member] = await tx
      .select({ id: memberships.id })
      .from(memberships)
      .where(and(eq(memberships.workspaceId, input.workspaceId), eq(memberships.userId, input.userId)))
      .limit(1);
    if (!member) throw new MemberError('notFound');
    if (!(await mayResetAccount(input.workspaceId, input.admin.id, input.userId))) throw new MemberError('sharedAccount');
    await tx.update(users).set({ twoFactorEnabled: false }).where(eq(users.id, input.userId));
    await tx.delete(twoFactors).where(eq(twoFactors.userId, input.userId));
    await recordAudit(
      {
        workspaceId: input.workspaceId,
        actorType: 'user',
        actorId: input.admin.id,
        action: 'two_factor.removed',
        target: input.userId,
        metadata: {},
      },
      tx,
    );
  });
  await forgetTrustedDevices(input.userId);
}

/* ------------------------------------------------------------------ */
/* Signing in                                                          */
/* ------------------------------------------------------------------ */

declare global {
  var __clewwikiCodeByClient: TokenBucketRateLimiter | undefined;
  var __clewwikiConfirmLimiter: TokenBucketRateLimiter | undefined;
}

export function resetCodeLimit(): void {
  globalThis.__clewwikiCodeByClient?.reset();
  globalThis.__clewwikiConfirmLimiter?.reset();
}

/** Without spaces, and with the hyphen of a backup code when it was left out. */
const digits = (code: string): string => code.replace(/\s+/g, '').replace(/^([A-Za-z0-9]{5})([A-Za-z0-9]{5})$/, '$1-$2');

/** The name of the error the library answered with, or an empty string. */
function errorCode(error: unknown): string {
  const body = (error as { body?: { code?: unknown } } | null)?.body;
  return typeof body?.code === 'string' ? body.code : '';
}

/**
 * Whose sign-in is waiting for a code, or null. For showing the page and for
 * the audit log only: the cookie's signature is the library's to check, when
 * the code is.
 */
export async function pendingSecondStep(headers: Headers): Promise<string | null> {
  const cookie = /(?:^|;\s*)(?:__Secure-)?better-auth\.two_factor=([^;]+)/.exec(headers.get('cookie') ?? '')?.[1];
  const identifier = cookie?.split('.')[0];
  if (!identifier?.startsWith('2fa-')) return null;
  const [row] = await getDatabase()
    .select({ userId: verifications.value })
    .from(verifications)
    .where(and(eq(verifications.identifier, identifier), gt(verifications.expiresAt, new Date())))
    .limit(1);
  return row?.userId ?? null;
}

/** Somebody has the password and not the second step: the clearest sign of a stolen one. */
async function auditRefusedCode(userId: string | null, headers: Headers, reason: string): Promise<void> {
  if (!userId) return;
  try {
    const workspaceId = (await getMembershipForUser(userId))?.workspaceId ?? (await getDefaultWorkspace())?.id;
    if (!workspaceId) return;
    await recordAudit({
      workspaceId,
      actorType: 'user',
      actorId: userId,
      action: 'auth.code_failed',
      target: 'login',
      metadata: { client: resolveClientAddress(headers), reason },
    });
  } catch (error) {
    console.error('[auth] a refused code could not be audited', error);
  }
}

export type CodeRefusal = 'code' | 'expired' | 'locked' | 'tooMany';
export type SecondStepResult = { ok: true; userId: string } | { ok: false; reason: CodeRefusal };

/**
 * Finishes a sign-in whose password was right. Who it is comes from the signed
 * cookie that step left, never from the form.
 */
export async function completeSecondStep(input: {
  code: string;
  trustDevice: boolean;
  headers: Headers;
}): Promise<SecondStepResult> {
  globalThis.__clewwikiCodeByClient ??= new TokenBucketRateLimiter(30, 15 * 60);
  globalThis.__clewwikiCodeByClient.prune();
  if (!globalThis.__clewwikiCodeByClient.consume(clientKey(input.headers)).allowed) return { ok: false, reason: 'locked' };

  const code = digits(input.code);
  const body = { code, trustDevice: input.trustDevice };
  const waiting = await pendingSecondStep(input.headers);
  try {
    const result = /^\d{6}$/.test(code)
      ? await auth.api.verifyTOTP({ body, headers: input.headers })
      : await auth.api.verifyBackupCode({ body, headers: input.headers });
    return { ok: true, userId: result.user.id };
  } catch (error) {
    const reason = refusal(errorCode(error));
    await auditRefusedCode(waiting, input.headers, reason);
    return { ok: false, reason };
  }
}

function refusal(code: string): CodeRefusal {
  if (code === 'INVALID_CODE' || code === 'INVALID_BACKUP_CODE') return 'code';
  if (code === 'ACCOUNT_TEMPORARILY_LOCKED') return 'locked';
  if (code === 'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE') return 'tooMany';
  // No cookie, or an old one: the password comes first again.
  return 'expired';
}
