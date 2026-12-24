import 'server-only';

import { createHmac, randomBytes } from 'node:crypto';

import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto';
import { and, asc, eq, gt, inArray, isNull, lte, or, lt, sql } from 'drizzle-orm';
import { toPrivateHosts } from '@clewwiki/import/address';
import { createGuardedFetch } from '@clewwiki/import/transport';
import {
  agentTokens,
  auditLog,
  devReleases,
  discussions,
  pageComments,
  pages,
  spaceWebhooks,
  spaces,
  users,
} from '@clewwiki/db';
import { createTranslator } from 'next-intl';

import { defaultLocale, isLocale } from '@/i18n/locale';

import { recordAudit } from '../audit';
import { getDatabase } from '../db';
import { getAppBaseUrl, getAuthSecret, getWebhookPrivateHosts } from '../env';
import { TokenBucketRateLimiter } from '../rate-limit';
import { spaceDiscussionHref, spaceHref, spacePageHref, spaceReleaseHref, spaceTrashHref } from '../spaces/urls';
import { actionsOf, chatSafe, isWebhookTopic } from './events';
import type { WebhookTopic } from './events';

/**
 * Telling a team's chat, or a program of its own, what happened in a space.
 *
 * One POST at most once a minute with everything since the last one. `text` is
 * what Slack, Mattermost and Rocket.Chat show; `events` is the same for a
 * program, signed so that it can tell who is calling. Titles, names and links
 * only: the text of a page never leaves with it.
 *
 * The address is chosen by whoever runs the space, who is not trusted with the
 * network of the instance, so requests go through the guarded transport.
 */

/** Longer than a write takes to commit: a row is stamped when its transaction starts. */
const SETTLE_MS = 10_000;
const MAX_COVER_MS = 24 * 60 * 60 * 1000;
const MAX_ROWS = 200;
const LISTED = 20;
/** An address that has not answered for this long is switched off, and the settings say so. */
const GIVE_UP_MS = 3 * 24 * 60 * 60 * 1000;
const RETRY_MS = 5 * 60 * 1000;

export type PostLike = (url: string, init: RequestInit) => Promise<Response>;

function guardedPost(): PostLike {
  return createGuardedFetch({
    privateHosts: toPrivateHosts(getWebhookPrivateHosts()),
    maxResponseBytes: 64 * 1024,
    timeoutMs: 10_000,
  }) as PostLike;
}

export type WebhookErrorCode = 'url' | 'topics' | 'rateLimited' | 'failed';

export class WebhookError extends Error {
  constructor(
    readonly code: WebhookErrorCode,
    readonly detail: string = '',
  ) {
    super(code);
    this.name = 'WebhookError';
  }
}

export interface WebhookState {
  host: string;
  topics: WebhookTopic[];
  enabled: boolean;
  lastError: string | null;
}

export async function readWebhook(spaceId: string): Promise<WebhookState | null> {
  const [row] = await getDatabase()
    .select({
      host: spaceWebhooks.host,
      topics: spaceWebhooks.topics,
      enabled: spaceWebhooks.enabled,
      lastError: spaceWebhooks.lastError,
    })
    .from(spaceWebhooks)
    .where(eq(spaceWebhooks.spaceId, spaceId))
    .limit(1);
  return row ? { ...row, topics: row.topics.filter(isWebhookTopic) } : null;
}

function parseAddress(value: string): URL {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new WebhookError('url');
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || value.length > 2000) {
    throw new WebhookError('url');
  }
  return url;
}

export interface SaveWebhookInput {
  workspaceId: string;
  spaceId: string;
  userId: string;
  /** Empty keeps the address there is. */
  url: string;
  topics: readonly string[];
  locale: string;
}

/** Saves the setting. A new address gets a new signing key, returned once and not shown again. */
export async function saveWebhook(input: SaveWebhookInput, now: Date = new Date()): Promise<{ secret: string | null }> {
  const topics = input.topics.filter(isWebhookTopic);
  if (topics.length === 0) throw new WebhookError('topics');
  const db = getDatabase();
  const key = getAuthSecret();
  const changes = { topics, locale: input.locale, enabled: true, sentUntil: now, failingSince: null, lastError: null, triedAt: null };

  let secret: string | null = null;
  await db.transaction(async (tx) => {
    let host: string;
    if (input.url.trim() === '') {
      const [row] = await tx
        .update(spaceWebhooks)
        .set(changes)
        .where(eq(spaceWebhooks.spaceId, input.spaceId))
        .returning({ host: spaceWebhooks.host });
      if (!row) throw new WebhookError('url');
      host = row.host;
    } else {
      const url = parseAddress(input.url);
      host = url.host;
      secret = `whsec_${randomBytes(32).toString('base64url')}`;
      const sealed = {
        host,
        urlSealed: await symmetricEncrypt({ key, data: url.toString() }),
        secretSealed: await symmetricEncrypt({ key, data: secret }),
      };
      await tx
        .insert(spaceWebhooks)
        .values({ spaceId: input.spaceId, ...sealed, ...changes })
        .onConflictDoUpdate({ target: spaceWebhooks.spaceId, set: { ...sealed, ...changes } });
    }
    await recordAudit(
      {
        workspaceId: input.workspaceId,
        actorType: 'user',
        actorId: input.userId,
        action: 'space.webhook_set',
        target: input.spaceId,
        metadata: { host, topics },
      },
      tx,
    );
  });
  return { secret };
}

export async function removeWebhook(input: { workspaceId: string; spaceId: string; userId: string }): Promise<void> {
  await getDatabase().transaction(async (tx) => {
    const [gone] = await tx
      .delete(spaceWebhooks)
      .where(eq(spaceWebhooks.spaceId, input.spaceId))
      .returning({ host: spaceWebhooks.host });
    if (!gone) return;
    await recordAudit(
      {
        workspaceId: input.workspaceId,
        actorType: 'user',
        actorId: input.userId,
        action: 'space.webhook_removed',
        target: input.spaceId,
        metadata: { host: gone.host },
      },
      tx,
    );
  });
}

/* ------------------------------------------------------------------ */
/* Sending                                                             */
/* ------------------------------------------------------------------ */

type Row = typeof spaceWebhooks.$inferSelect;
type Say = (key: string, values?: Record<string, string | number>) => string;

async function sayer(locale: string): Promise<Say> {
  const known = isLocale(locale) ? locale : defaultLocale;
  const messages = (
    (await import(`../../../messages/${known}.json`)) as { default: Record<string, Record<string, string>> }
  ).default;
  return createTranslator({ locale: known, messages, namespace: 'webhook' }) as unknown as Say;
}

async function post(row: Row, body: Record<string, unknown>, send: PostLike): Promise<void> {
  const key = getAuthSecret();
  const [url, secret] = await Promise.all([
    symmetricDecrypt({ key, data: row.urlSealed }),
    symmetricDecrypt({ key, data: row.secretSealed }),
  ]);
  const text = JSON.stringify(body);
  const timestamp = Math.floor(Date.now() / 1000).toString();
  let response: Response;
  try {
    response = await send(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': String(Buffer.byteLength(text)),
        'user-agent': 'clewwiki',
        'x-clewwiki-timestamp': timestamp,
        'x-clewwiki-signature': `sha256=${createHmac('sha256', secret).update(`${timestamp}.${text}`).digest('hex')}`,
      },
      body: text,
    });
  } catch {
    // Not the cause: it can name an address inside the network.
    throw new WebhookError('failed', 'no answer');
  }
  if (!response.ok) throw new WebhookError('failed', `HTTP ${response.status}`);
}

export interface WebhookEvent {
  event: string;
  at: string;
  by: { type: 'user' | 'agent'; name: string };
  title: string;
  url: string;
}

/** What happened in a space in a stretch of time; saving one page ten times is one event. */
async function eventsBetween(
  space: { id: string; key: string; workspaceId: string },
  topics: readonly string[],
  after: Date,
  until: Date,
): Promise<{ events: WebhookEvent[]; covered: Date }> {
  const db = getDatabase();
  const rows = await db
    .select({
      action: auditLog.action,
      target: auditLog.target,
      at: auditLog.createdAt,
      actorType: auditLog.actorType,
      actorId: auditLog.actorId,
      userName: users.name,
      agentName: agentTokens.name,
      pageId: pages.id,
      pageTitle: pages.title,
      commentId: pageComments.id,
      discussionTitle: discussions.title,
      releaseName: devReleases.name,
    })
    .from(auditLog)
    .leftJoin(pageComments, eq(sql`${pageComments.id}::text`, auditLog.target))
    .leftJoin(pages, eq(sql`${pages.id}::text`, sql`coalesce(${pageComments.pageId}::text, ${auditLog.target})`))
    .leftJoin(discussions, eq(sql`${discussions.id}::text`, auditLog.target))
    .leftJoin(devReleases, eq(sql`${devReleases.id}::text`, auditLog.target))
    .leftJoin(users, and(eq(auditLog.actorType, 'user'), eq(users.id, auditLog.actorId)))
    .leftJoin(agentTokens, and(eq(auditLog.actorType, 'agent'), eq(sql`${agentTokens.id}::text`, auditLog.actorId)))
    .where(
      and(
        eq(auditLog.workspaceId, space.workspaceId),
        gt(auditLog.createdAt, after),
        lte(auditLog.createdAt, until),
        inArray(auditLog.action, actionsOf(topics)),
        or(eq(pages.spaceId, space.id), eq(discussions.spaceId, space.id), eq(devReleases.spaceId, space.id)),
      ),
    )
    .orderBy(asc(auditLog.createdAt))
    .limit(MAX_ROWS);

  const base = getAppBaseUrl().replace(/\/+$/, '');
  const found = new Map<string, WebhookEvent>();
  for (const row of rows) {
    const target = row.target ?? '';
    let href: string;
    if (row.action.startsWith('discussion.')) href = spaceDiscussionHref(space.key, target);
    else if (row.action.startsWith('release.')) href = spaceReleaseHref(space.key, target);
    else if (row.commentId !== null) href = `${spacePageHref(space.key, row.pageId ?? '')}#thread-${row.commentId}`;
    else if (row.action === 'page.deleted' || row.action === 'page.review_declined') href = spaceTrashHref(space.key);
    else href = spacePageHref(space.key, row.pageId ?? target);

    const id = `${row.action} ${target} ${row.actorId}`;
    // Set again at its latest time, so the order stays that of the last change.
    found.delete(id);
    found.set(id, {
      event: row.action,
      at: row.at.toISOString(),
      by: { type: row.actorType, name: row.userName ?? row.agentName ?? '—' },
      title: row.discussionTitle ?? row.releaseName ?? row.pageTitle ?? '',
      url: `${base}${href}`,
    });
  }
  // A full batch stops at its last row; what came after goes with the next message.
  const covered = rows.length === MAX_ROWS ? (rows.at(-1)?.at ?? until) : until;
  return { events: [...found.values()], covered };
}

/** Sends what is due. Safe in several replicas: whoever moves `tried_at` first has the address. */
export async function sendDueWebhooks(now: Date = new Date(), send: PostLike = guardedPost()): Promise<{ sent: number }> {
  const db = getDatabase();
  const calm = new Date(now.getTime() - 30_000);
  const retry = new Date(now.getTime() - RETRY_MS);
  const due = await db
    .update(spaceWebhooks)
    .set({ triedAt: now })
    .where(
      and(
        eq(spaceWebhooks.enabled, true),
        or(
          isNull(spaceWebhooks.triedAt),
          and(isNull(spaceWebhooks.failingSince), lt(spaceWebhooks.triedAt, calm)),
          lt(spaceWebhooks.triedAt, retry),
        ),
      ),
    )
    .returning();

  const outcomes = await Promise.all(
    due.map(async (row) => {
      try {
        return await deliver(row, now, send);
      } catch (error) {
        console.error('[webhook] the news of a space could not be prepared', error);
        return false;
      }
    }),
  );
  return { sent: outcomes.filter(Boolean).length };
}

async function deliver(row: Row, now: Date, send: PostLike): Promise<boolean> {
  const db = getDatabase();
  const [space] = await db
    .select({ id: spaces.id, key: spaces.key, name: spaces.name, workspaceId: spaces.workspaceId })
    .from(spaces)
    .where(eq(spaces.id, row.spaceId))
    .limit(1);
  if (!space) return false;

  const until = new Date(now.getTime() - SETTLE_MS);
  const after = new Date(Math.max(row.sentUntil.getTime(), now.getTime() - MAX_COVER_MS));
  if (until.getTime() <= after.getTime()) return false;
  const { events, covered } = await eventsBetween(space, row.topics, after, until);
  const mine = and(eq(spaceWebhooks.spaceId, row.spaceId), eq(spaceWebhooks.urlSealed, row.urlSealed));

  if (events.length > 0) {
    const t = await sayer(row.locale);
    const lines = events.slice(0, LISTED).map((event) => {
      const what = t(event.event.replace('.', '_'), { title: chatSafe(event.title) });
      return `${chatSafe(event.by.name)}: ${what}\n${event.url}`;
    });
    if (events.length > LISTED) lines.push(t('more', { count: events.length - LISTED }));
    try {
      await post(
        row,
        { text: `${chatSafe(space.name)}\n${lines.join('\n')}`, space: { key: space.key, name: space.name }, events },
        send,
      );
    } catch (error) {
      const reason = error instanceof WebhookError ? error.detail : 'no answer';
      const since = row.failingSince ?? now;
      const giveUp = now.getTime() - since.getTime() > GIVE_UP_MS;
      await db
        .update(spaceWebhooks)
        .set({ failingSince: since, lastError: reason, ...(giveUp ? { enabled: false } : {}) })
        .where(mine);
      console.error(`[webhook] ${row.host} did not take the news of space ${space.key}: ${reason}`);
      return false;
    }
  }
  await db.update(spaceWebhooks).set({ sentUntil: covered, failingSince: null, lastError: null }).where(mine);
  return events.length > 0;
}

declare global {
  var __clewwikiWebhookTests: TokenBucketRateLimiter | undefined;
}

/** One message now, so that whoever sets it up sees it arrive. */
export async function testWebhook(spaceId: string, userId: string, send: PostLike = guardedPost()): Promise<void> {
  globalThis.__clewwikiWebhookTests ??= new TokenBucketRateLimiter(10, 15 * 60);
  if (!globalThis.__clewwikiWebhookTests.consume(userId).allowed) throw new WebhookError('rateLimited');
  const [found] = await getDatabase()
    .select({ row: spaceWebhooks, key: spaces.key, name: spaces.name })
    .from(spaceWebhooks)
    .innerJoin(spaces, eq(spaces.id, spaceWebhooks.spaceId))
    .where(eq(spaceWebhooks.spaceId, spaceId))
    .limit(1);
  if (!found) throw new WebhookError('url');
  const t = await sayer(found.row.locale);
  const url = `${getAppBaseUrl().replace(/\/+$/, '')}${spaceHref(found.key)}`;
  await post(
    found.row,
    { text: `${t('test', { space: chatSafe(found.name) })}\n${url}`, space: { key: found.key, name: found.name }, events: [] },
    send,
  );
}
