import 'server-only';

import { createHmac } from 'node:crypto';

import { eq } from 'drizzle-orm';
import { createTranslator } from 'next-intl';
import { mailDigests, users } from '@clewwiki/db';

import { defaultLocale, isLocale } from '@/i18n/locale';

import { secureCompareHash } from '../agent-token-crypto';
import { recordAudit } from '../audit';
import { getDatabase } from '../db';
import { getAppBaseUrl, getAuthSecret } from '../env';
import { readMailSettings } from '../mail/settings';
import { sendMail } from '../mail/smtp';
import type { MailMessage } from '../mail/smtp';
import { TokenBucketRateLimiter } from '../rate-limit';
import { markEmailVerified } from './verified';

/**
 * Showing that an address is one's own, for an account that was made by asking
 * to join: nobody but its owner ever vouched for the address it was made with.
 *
 * The link goes to the address and works only for somebody signed in to that
 * account. Either half alone proves nothing: whoever registered a stranger's
 * address never sees the message, and the stranger who opens it is not signed
 * in to the account. It holds no state: it is signed over the account, the
 * address and the time it runs out, so another address makes it worthless.
 */

const LINK_TTL_MS = 3 * 24 * 60 * 60 * 1000;
const TOKEN = /^(\d{13})\.([0-9a-f]{64})$/;

declare global {
  var __clewwikiConfirmMail: TokenBucketRateLimiter | undefined;
}

/** Three messages an hour to one account. */
function limiter(): TokenBucketRateLimiter {
  globalThis.__clewwikiConfirmMail ??= new TokenBucketRateLimiter(3, 60 * 60);
  globalThis.__clewwikiConfirmMail.prune();
  return globalThis.__clewwikiConfirmMail;
}

/** Tests only. */
export function resetConfirmMailLimit(): void {
  globalThis.__clewwikiConfirmMail = undefined;
}

const sign = (account: { id: string; email: string }, until: number): string =>
  createHmac('sha256', getAuthSecret())
    .update(JSON.stringify(['clewwiki:confirm-address', account.id, account.email.toLowerCase(), until]))
    .digest('hex');

async function accountOf(userId: string) {
  const [row] = await getDatabase()
    .select({ id: users.id, email: users.email, name: users.name, verified: users.emailVerified, locale: mailDigests.locale })
    .from(users)
    .leftJoin(mailDigests, eq(mailDigests.userId, users.id))
    .where(eq(users.id, userId))
    .limit(1);
  return row ?? null;
}

export type ConfirmMailResult = 'sent' | 'off' | 'confirmed' | 'limited';

/** Sends the link to the account's own address. `joined` names the organization that has just let the person in. */
export async function sendAddressConfirmation(
  input: { userId: string; joined?: string },
  send?: (message: MailMessage) => Promise<void>,
  now: Date = new Date(),
): Promise<ConfirmMailResult> {
  const settings = readMailSettings();
  const deliver = send ?? (settings ? (message: MailMessage) => sendMail(settings, message) : null);
  if (deliver === null) return 'off';
  const account = await accountOf(input.userId);
  if (!account || account.verified) return 'confirmed';
  if (!limiter().consume(account.id, now.getTime()).allowed) return 'limited';

  const locale = isLocale(account.locale) ? account.locale : defaultLocale;
  const messages = ((await import(`../../../messages/${locale}.json`)) as { default: Record<string, Record<string, string>> }).default;
  const t = createTranslator({ locale, messages, namespace: 'confirmAddress' }) as unknown as (
    key: string,
    values?: Record<string, string>,
  ) => string;
  const until = now.getTime() + LINK_TTL_MS;
  const url = `${getAppBaseUrl().replace(/\/+$/, '')}/confirm/${until}.${sign(account, until)}`;
  const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();
  const name = oneLine(account.name);
  await deliver({
    to: account.email,
    subject: t('mailSubject'),
    text: input.joined === undefined ? t('mailBody', { name, url }) : t('mailBodyJoined', { name, url, org: oneLine(input.joined) }),
  });
  return 'sent';
}

/** Whether a link is this account's and still good. */
export async function checkConfirmation(userId: string, token: string, now: Date = new Date()): Promise<'good' | 'bad' | 'confirmed'> {
  const account = await accountOf(userId);
  if (!account) return 'bad';
  if (account.verified) return 'confirmed';
  const [, until, mac] = TOKEN.exec(token) ?? [];
  if (until === undefined || mac === undefined || Number(until) <= now.getTime()) return 'bad';
  return secureCompareHash(mac, sign(account, Number(until))) ? 'good' : 'bad';
}

export async function confirmAddress(
  input: { workspaceId: string; userId: string; token: string },
  now: Date = new Date(),
): Promise<boolean> {
  const state = await checkConfirmation(input.userId, input.token, now);
  if (state !== 'good') return state === 'confirmed';
  await markEmailVerified(input.userId);
  await recordAudit({
    workspaceId: input.workspaceId,
    actorType: 'user',
    actorId: input.userId,
    action: 'account.address_confirmed',
    target: input.userId,
    metadata: {},
  });
  return true;
}
