import 'server-only';

import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import { createTranslator } from 'next-intl';
import { mailDigests, memberships, users } from '@clewwiki/db';

import { defaultLocale, isLocale } from '@/i18n/locale';
import type { Locale } from '@/i18n/locale';

import { getDatabase } from '../db';
import { getAppBaseUrl } from '../env';
import { inboxItemHref } from '../inbox/serialize';
import { INBOX_MAX_LIMIT, getInbox } from '../inbox/service';
import type { InboxItem, InboxKind } from '../inbox/service';
import { lacksTwoStep } from '../members/two-step-rule';
import { spaceRightsForUser } from '../spaces/visibility';
import { getWorkspaceById, listMembershipsForUser } from '../workspace';
import { lastDue, readDigestHour } from './digest-hour';
import { readMailSettings } from './settings';
import { sendMail } from './smtp';
import type { MailMessage } from './smtp';

/**
 * One message a day about what waits in a person's inbox.
 *
 * Only what is addressed to them: a name written with `@`, an answer, a decision
 * about their page. Changes to watched pages stay in the inbox. Nothing new, or
 * everything read already: no message.
 *
 * A message leaves the instance and stays in a mailbox after somebody has lost
 * access here, so it says who and where, and never what was written.
 */

const TOLD: ReadonlySet<InboxKind> = new Set<InboxKind>([
  'mention',
  'discussion.message',
  'discussion.resolved',
  'comment.reply',
  'comment.new',
  'review.decided',
]);
const DAY_MS = 24 * 60 * 60 * 1000;
/** After days without mail the message still covers no more than this. */
const MAX_COVER_MS = 7 * DAY_MS;
const LISTED = 20;
/** A mail server that is down is not asked once for every person. */
const GIVE_UP_AFTER = 3;

export async function digestEnabled(userId: string): Promise<boolean> {
  const [row] = await getDatabase()
    .select({ enabled: mailDigests.enabled })
    .from(mailDigests)
    .where(eq(mailDigests.userId, userId))
    .limit(1);
  return row?.enabled ?? true;
}

/** Switched back on, it starts from now: what came in between is not sent after the fact. */
export async function setDigestEnabled(userId: string, enabled: boolean, now: Date = new Date()): Promise<void> {
  const set = enabled ? { enabled, coveredUntil: now } : { enabled };
  await getDatabase()
    .insert(mailDigests)
    .values({ userId, ...set })
    .onConflictDoUpdate({ target: mailDigests.userId, set });
}

/** Remembers the language to write in. Never stands in the way of what the person was doing. */
export async function rememberMailLocale(userId: string, locale: string): Promise<void> {
  if (!isLocale(locale)) return;
  try {
    await getDatabase()
      .insert(mailDigests)
      .values({ userId, locale })
      .onConflictDoUpdate({ target: mailDigests.userId, set: { locale } });
  } catch (error) {
    console.error('[mail] the language of a person could not be kept', error);
  }
}

type IntlMessages = Record<string, Record<string, string>>;

interface Group {
  name: string;
  slug: string;
  items: InboxItem[];
}

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

async function compose(
  person: { name: string; email: string },
  locale: Locale,
  groups: Group[],
  severalOrgs: boolean,
): Promise<MailMessage> {
  const messages = ((await import(`../../../messages/${locale}.json`)) as { default: IntlMessages }).default;
  type Say = (key: string, values?: Record<string, string | number>) => string;
  const t = createTranslator({ locale, messages, namespace: 'digest' }) as unknown as Say;
  const inbox = createTranslator({ locale, messages, namespace: 'inbox' }) as unknown as Say;
  const base = getAppBaseUrl().replace(/\/+$/, '');
  // Another organization's page opens only once the reader is switched to it.
  const link = (slug: string, href: string): string =>
    severalOrgs ? `${base}/o/${slug}?next=${encodeURIComponent(href)}` : `${base}${href}`;

  const count = groups.reduce((sum, group) => sum + group.items.length, 0);
  const parts = [t('hello', { name: oneLine(person.name) }), t('intro', { count })];
  for (const group of groups) {
    if (severalOrgs) parts.push(oneLine(group.name).toUpperCase());
    for (const item of group.items.slice(0, LISTED)) {
      const kind = item.kind.replace('.', '_');
      const decided = item.kind === 'discussion.resolved' || item.kind === 'review.decided' ? `_${item.decision}` : '';
      const what = inbox(`kind_${kind}${decided}`);
      parts.push(`${oneLine(item.title)}\n${item.by ? `${oneLine(item.by.label)}: ` : ''}${what}\n${link(group.slug, inboxItemHref(item))}`);
    }
    if (group.items.length > LISTED) {
      parts.push(t('more', { count: group.items.length - LISTED, url: link(group.slug, '/inbox') }));
    }
  }
  parts.push(t('stop', { url: `${base}/settings/account#mail` }));
  return { to: person.email, subject: t('subject', { count }), text: parts.join('\n\n') };
}

/** What one person has not read and has not been told about, by organization. */
async function collect(userId: string, since: Date, now: Date): Promise<{ groups: Group[]; severalOrgs: boolean }> {
  const orgs = await listMembershipsForUser(userId);
  const groups: Group[] = [];
  for (const org of orgs) {
    const workspace = await getWorkspaceById(org.workspaceId);
    // An organization closed to them until the second step is set up tells them nothing either.
    if (!workspace || (await lacksTwoStep(workspace, userId))) continue;
    const { spaceIds } = await spaceRightsForUser(workspace.id, userId, org.role);
    const inbox = await getInbox({
      workspaceId: workspace.id,
      actor: { type: 'user', id: userId },
      spaceIds,
      unreadOnly: true,
      limit: INBOX_MAX_LIMIT,
      now,
    });
    const items = inbox.items.filter((item) => item.unread && TOLD.has(item.kind) && item.at.getTime() > since.getTime());
    if (items.length > 0) groups.push({ name: org.name, slug: org.slug, items });
  }
  return { groups, severalOrgs: orgs.length > 1 };
}

/** Sends the messages that are due. Safe to run often and in several replicas: each person is taken once a day. */
export async function sendDueDigests(
  now: Date = new Date(),
  send?: (message: MailMessage) => Promise<void>,
): Promise<{ sent: number; failed: number }> {
  const hour = readDigestHour();
  const settings = readMailSettings();
  const deliver = send ?? (settings ? (message: MailMessage) => sendMail(settings, message) : null);
  if (hour === null || deliver === null) return { sent: 0, failed: 0 };

  const db = getDatabase();
  const due = lastDue(now, hour);
  const people = await db
    .selectDistinct({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .innerJoin(memberships, eq(memberships.userId, users.id))
    .leftJoin(mailDigests, eq(mailDigests.userId, users.id))
    .where(
      and(
        eq(users.emailVerified, true),
        sql`${mailDigests.enabled} is not false`,
        or(isNull(mailDigests.triedAt), lt(mailDigests.triedAt, due)),
      ),
    );

  let sent = 0;
  let failed = 0;
  for (const person of people) {
    const [taken] = await db
      .insert(mailDigests)
      .values({ userId: person.id, triedAt: now })
      .onConflictDoUpdate({
        target: mailDigests.userId,
        set: { triedAt: now },
        setWhere: and(eq(mailDigests.enabled, true), or(isNull(mailDigests.triedAt), lt(mailDigests.triedAt, due))),
      })
      .returning({ locale: mailDigests.locale, coveredUntil: mailDigests.coveredUntil });
    if (!taken) continue;

    try {
      const earliest = now.getTime() - MAX_COVER_MS;
      const since = new Date(Math.max(taken.coveredUntil?.getTime() ?? now.getTime() - DAY_MS, earliest));
      const { groups, severalOrgs } = await collect(person.id, since, now);
      if (groups.length > 0) {
        const locale = isLocale(taken.locale) ? taken.locale : defaultLocale;
        await deliver(await compose(person, locale, groups, severalOrgs));
        sent += 1;
      }
      await db.update(mailDigests).set({ coveredUntil: now }).where(eq(mailDigests.userId, person.id));
    } catch (error) {
      failed += 1;
      console.error('[mail] a daily message could not be sent', error);
      if (failed >= GIVE_UP_AFTER) break;
    }
  }
  return { sent, failed };
}
