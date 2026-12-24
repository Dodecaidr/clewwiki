import 'server-only';

import { randomBytes } from 'node:crypto';

import { and, asc, eq, isNull, like, ne, sql } from 'drizzle-orm';
import { accounts, memberships, passwordResets, users, verifications } from '@clewwiki/db';

import { hashTokenSecret, secureCompareHash } from '../agent-token-crypto';
import { recordAudit } from '../audit';
import { auth } from '../auth';
import { getDatabase } from '../db';
import { TokenBucketRateLimiter } from '../rate-limit';
import { getMembership, isInstanceAdmin } from '../workspace';
import { MemberError } from './service';
import type { Admin } from './service';

/**
 * What a member can do about their own account, and what an administrator can
 * do when somebody has lost theirs.
 *
 * A person changes their own name, and their own password by giving the current
 * one. Changing the password signs every other session out: whoever changes a
 * password because they think somebody else has it means exactly that.
 *
 * A *forgotten* password is set through a link, and the link has to reach the
 * right person. Three things can vouch for that: an administrator, who makes it
 * for a member and hands it over; the account's own mailbox, when the operator
 * configured outgoing mail; and access to the server itself, where
 * `clewwiki reset-password` prints one — which is how the last administrator
 * gets back in (`docker/clewwiki.mjs`). All three are the same link: shown once,
 * stored as a hash, good once. Using it sets the password and signs every
 * session of that account out; it does not sign the visitor in, so the new
 * password is proven by using it.
 */

export const PASSWORD_RESET_TTL_MS = 24 * 60 * 60 * 1000;
/** A link in a mailbox is used at once or not at all. */
export const MAILED_RESET_TTL_MS = 60 * 60 * 1000;
const MIN_PASSWORD = 12;
const MAX_PASSWORD = 256;

const TOKEN_LABEL = 'cwr';
const TOKEN_PATTERN = /^cwr_([A-Za-z0-9_-]{6,32})\.([A-Za-z0-9_-]{16,128})$/;

declare global {
  var __clewwikiPasswordChangeLimiter: TokenBucketRateLimiter | undefined;
}

/** Five tries a quarter of an hour: a stolen session does not get to guess the password behind it. */
export function passwordChangeLimiter(): TokenBucketRateLimiter {
  globalThis.__clewwikiPasswordChangeLimiter ??= new TokenBucketRateLimiter(5, 15 * 60);
  return globalThis.__clewwikiPasswordChangeLimiter;
}

export function resetPasswordChangeBudget(): void {
  globalThis.__clewwikiPasswordChangeLimiter?.reset();
}

function assertPassword(password: string): void {
  if (password.length < MIN_PASSWORD || password.length > MAX_PASSWORD) throw new MemberError('password');
}

/* ------------------------------------------------------------------ */
/* One's own account                                                   */
/* ------------------------------------------------------------------ */

export interface OwnAccount {
  workspaceId: string;
  userId: string;
  /** The request's headers: the authentication library reads the session from them. */
  headers: Headers;
}

export async function changeOwnName(account: OwnAccount, rawName: string): Promise<string> {
  const name = rawName.trim().replace(/\s+/g, ' ');
  if (name === '' || name.length > 100) throw new MemberError('name');

  await auth.api.updateUser({ body: { name }, headers: account.headers });
  await recordAudit({
    workspaceId: account.workspaceId,
    actorType: 'user',
    actorId: account.userId,
    action: 'account.renamed',
    target: account.userId,
    metadata: {},
  });
  return name;
}

/** Every device that skips the second step has to do it again; see `./two-factor`. */
export async function forgetTrustedDevices(userId: string): Promise<void> {
  await getDatabase()
    .delete(verifications)
    .where(and(eq(verifications.value, userId), like(verifications.identifier, 'trust-device-%')));
}

export async function changeOwnPassword(
  account: OwnAccount,
  input: { currentPassword: string; newPassword: string },
): Promise<void> {
  assertPassword(input.newPassword);
  if (!passwordChangeLimiter().consume(account.userId).allowed) throw new MemberError('rateLimited');

  try {
    await auth.api.changePassword({
      body: { currentPassword: input.currentPassword, newPassword: input.newPassword, revokeOtherSessions: true },
      headers: account.headers,
    });
  } catch {
    // The library's error is not passed on: it is the same answer whatever was wrong.
    throw new MemberError('currentPassword');
  }
  await forgetTrustedDevices(account.userId);

  await recordAudit({
    workspaceId: account.workspaceId,
    actorType: 'user',
    actorId: account.userId,
    action: 'account.password_changed',
    target: account.userId,
    metadata: { other_sessions_revoked: true },
  });
}

/* ------------------------------------------------------------------ */
/* A reset link, made by an administrator                              */
/* ------------------------------------------------------------------ */

/**
 * Whether an administrator of one organization may reset this account.
 *
 * An account is shared by every organization its owner belongs to, so a reset
 * link opens all of them. An organization's administrator may make one only for
 * somebody who is nowhere else; an account that reaches further, or that runs
 * the instance, is the instance administrator's to help.
 */
export async function mayResetAccount(workspaceId: string, adminId: string, userId: string): Promise<boolean> {
  const membership = await getMembership(adminId, workspaceId);
  if (membership?.role !== 'admin') return false;
  if (await isInstanceAdmin(adminId)) return true;
  if (await isInstanceAdmin(userId)) return false;
  const [elsewhere] = await getDatabase()
    .select({ id: memberships.id })
    .from(memberships)
    .where(and(eq(memberships.userId, userId), ne(memberships.workspaceId, workspaceId)))
    .limit(1);
  return !elsewhere;
}

/** Makes a reset link for a member and returns its token — the only time it is readable. */
export async function createPasswordReset(
  input: { workspaceId: string; admin: Admin; userId: string },
  now: Date = new Date(),
): Promise<{ token: string; name: string; expiresAt: Date }> {
  const prefix = randomBytes(6).toString('base64url');
  const secret = randomBytes(32).toString('base64url');

  return getDatabase().transaction(async (tx) => {
    const [member] = await tx
      .select({ name: users.name })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(memberships.workspaceId, input.workspaceId), eq(memberships.userId, input.userId)))
      .limit(1);
    if (!member) throw new MemberError('notFound');
    if (!(await mayResetAccount(input.workspaceId, input.admin.id, input.userId))) throw new MemberError('sharedAccount');

    // One live link per account.
    await tx
      .update(passwordResets)
      .set({ revokedAt: now })
      .where(and(eq(passwordResets.userId, input.userId), isNull(passwordResets.usedAt), isNull(passwordResets.revokedAt)));

    const expiresAt = new Date(now.getTime() + PASSWORD_RESET_TTL_MS);
    const [created] = await tx
      .insert(passwordResets)
      .values({
        workspaceId: input.workspaceId,
        userId: input.userId,
        prefix,
        tokenHash: hashTokenSecret(secret),
        createdBy: input.admin.id,
        expiresAt,
      })
      .returning({ id: passwordResets.id });
    if (!created) throw new MemberError('generic');

    await recordAudit(
      {
        workspaceId: input.workspaceId,
        actorType: 'user',
        actorId: input.admin.id,
        action: 'password_reset.created',
        target: input.userId,
        metadata: { reset_id: created.id, expires_at: expiresAt.toISOString() },
      },
      tx,
    );
    return { token: `${TOKEN_LABEL}_${prefix}.${secret}`, name: member.name, expiresAt };
  });
}

/* ------------------------------------------------------------------ */
/* A reset link, sent to the account's own address                     */
/* ------------------------------------------------------------------ */

declare global {
  var __clewwikiResetByAccount: TokenBucketRateLimiter | undefined;
  var __clewwikiResetByClient: TokenBucketRateLimiter | undefined;
}

/** Three messages an hour to one mailbox, ten requests an hour from one client. */
export function consumeResetRequest(account: string, client: string): boolean {
  globalThis.__clewwikiResetByAccount ??= new TokenBucketRateLimiter(3, 60 * 60);
  globalThis.__clewwikiResetByClient ??= new TokenBucketRateLimiter(10, 60 * 60);
  globalThis.__clewwikiResetByAccount.prune();
  globalThis.__clewwikiResetByClient.prune();
  return (
    globalThis.__clewwikiResetByClient.consume(client).allowed &&
    globalThis.__clewwikiResetByAccount.consume(account).allowed
  );
}

export function resetResetRequestLimits(): void {
  globalThis.__clewwikiResetByAccount?.reset();
  globalThis.__clewwikiResetByClient?.reset();
}

/**
 * Makes a link for whoever has this address, to be sent there and nowhere else.
 *
 * Null when there is nobody to send one to: no such account, an account that is
 * a member of nothing, or one without a password, which signs in through the
 * organization's provider. The caller must not say which, or that it was null.
 * An administrator's link that is still open stays open: asking costs nothing,
 * so it must not take anything away from the person the account belongs to.
 */
export async function createMailedReset(
  rawEmail: string,
  now: Date = new Date(),
): Promise<{ token: string; email: string; name: string } | null> {
  const db = getDatabase();
  const [account] = await db
    .select({ id: users.id, email: users.email, name: users.name, workspaceId: memberships.workspaceId })
    .from(users)
    .innerJoin(memberships, eq(memberships.userId, users.id))
    .innerJoin(accounts, and(eq(accounts.userId, users.id), eq(accounts.providerId, 'credential')))
    .where(eq(sql`lower(${users.email})`, rawEmail.trim().toLowerCase()))
    .orderBy(asc(memberships.createdAt))
    .limit(1);
  if (!account) return null;

  const prefix = randomBytes(6).toString('base64url');
  const secret = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + MAILED_RESET_TTL_MS);
  await db.insert(passwordResets).values({
    workspaceId: account.workspaceId,
    userId: account.id,
    prefix,
    tokenHash: hashTokenSecret(secret),
    origin: 'email',
    expiresAt,
  });
  await recordAudit({
    workspaceId: account.workspaceId,
    actorType: 'user',
    actorId: account.id,
    action: 'password_reset.requested',
    target: account.id,
    metadata: { expires_at: expiresAt.toISOString() },
  });
  return { token: `${TOKEN_LABEL}_${prefix}.${secret}`, email: account.email, name: account.name };
}

export interface OpenPasswordReset {
  id: string;
  workspaceId: string;
  userId: string;
  email: string;
}

/** The reset a link belongs to, when the link still works — one answer for every way it can fail. */
export async function findOpenPasswordReset(token: string, now: Date = new Date()): Promise<OpenPasswordReset | null> {
  const match = TOKEN_PATTERN.exec(token.trim());
  const prefix = match?.[1];
  const secret = match?.[2];
  if (!prefix || !secret) return null;

  const [row] = await getDatabase()
    .select({
      id: passwordResets.id,
      workspaceId: passwordResets.workspaceId,
      userId: passwordResets.userId,
      createdBy: passwordResets.createdBy,
      origin: passwordResets.origin,
      email: users.email,
      tokenHash: passwordResets.tokenHash,
      expiresAt: passwordResets.expiresAt,
      usedAt: passwordResets.usedAt,
      revokedAt: passwordResets.revokedAt,
    })
    .from(passwordResets)
    .innerJoin(users, eq(users.id, passwordResets.userId))
    .where(eq(passwordResets.prefix, prefix))
    .limit(1);

  const matches = secureCompareHash(hashTokenSecret(secret), row?.tokenHash ?? hashTokenSecret(''));
  if (!row || !matches) return null;
  if (row.usedAt !== null || row.revokedAt !== null || row.expiresAt <= now) return null;
  // Checked again when the link is used: within its day the account may have
  // joined another organization, or its maker may have stopped being an administrator.
  if (row.origin === 'admin' && (row.createdBy === null || !(await mayResetAccount(row.workspaceId, row.createdBy, row.userId)))) {
    return null;
  }
  return { id: row.id, workspaceId: row.workspaceId, userId: row.userId, email: row.email };
}

/**
 * Sets the password a reset link was made for, and signs that account out
 * everywhere. The link is claimed first, so it sets one password however many
 * times it is submitted.
 */
export async function completePasswordReset(input: { token: string; password: string }): Promise<void> {
  assertPassword(input.password);
  const open = await findOpenPasswordReset(input.token);
  if (!open) throw new MemberError('invalidReset');

  const db = getDatabase();
  const [claimed] = await db
    .update(passwordResets)
    .set({ usedAt: new Date() })
    .where(and(eq(passwordResets.id, open.id), isNull(passwordResets.usedAt), isNull(passwordResets.revokedAt)))
    .returning({ id: passwordResets.id });
  if (!claimed) throw new MemberError('invalidReset');

  try {
    const context = await auth.$context;
    const hash = await context.password.hash(input.password);
    const linked = await context.internalAdapter.findAccounts(open.userId);
    if (linked.some((account) => account.providerId === 'credential')) {
      await context.internalAdapter.updatePassword(open.userId, hash);
    } else {
      // Somebody who has only ever come in through single sign-on.
      await context.internalAdapter.linkAccount({
        userId: open.userId,
        providerId: 'credential',
        accountId: open.userId,
        password: hash,
      });
    }
    await context.internalAdapter.deleteUserSessions(open.userId);
    await forgetTrustedDevices(open.userId);
    // An editor left open would go on showing what others type.
    const { disconnectUser } = await import('../collab/rooms');
    await disconnectUser(null, open.userId);
  } catch (error) {
    await db.update(passwordResets).set({ usedAt: null }).where(eq(passwordResets.id, open.id));
    console.error('[account] a password reset could not be completed', error);
    throw new MemberError('generic');
  }

  // Whatever other links were out there were for the password that is gone.
  await db
    .update(passwordResets)
    .set({ revokedAt: new Date() })
    .where(and(eq(passwordResets.userId, open.userId), isNull(passwordResets.usedAt), isNull(passwordResets.revokedAt)));

  await recordAudit({
    workspaceId: open.workspaceId,
    actorType: 'user',
    actorId: open.userId,
    action: 'password_reset.completed',
    target: open.userId,
    metadata: { reset_id: open.id, sessions_revoked: true },
  });
}
