import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as ClewwikiDb from '@clewwiki/db';
import type { Database } from '@clewwiki/db';
import type * as DrizzleOrm from 'drizzle-orm';

import type * as Digest from '@/lib/mail/digest';
import { lastDue, readDigestHour } from '@/lib/mail/digest-hour';
import type { MailMessage } from '@/lib/mail/smtp';

import { databaseUrl, prepareTestDatabase } from './helpers/database';
import { createTestAccount } from './helpers/session';
import type { TestAccount } from './helpers/session';

const probe = await prepareTestDatabase();
if (!probe.reachable) console.warn(`[integration] skipping daily message suite: ${probe.reason}`);

process.env.DATABASE_URL = databaseUrl;
process.env.BETTER_AUTH_SECRET ??= 'integration-test-secret-value-not-used-in-production';
process.env.BETTER_AUTH_URL ??= 'http://localhost:3000';

describe('the hour of the daily message', () => {
  it('is eight, another hour, or never', () => {
    expect(readDigestHour({})).toBe(8);
    expect(readDigestHour({ MAIL_DIGEST_HOUR: '0' })).toBe(0);
    expect(readDigestHour({ MAIL_DIGEST_HOUR: 'off' })).toBeNull();
    expect(() => readDigestHour({ MAIL_DIGEST_HOUR: '24' })).toThrow('0 to 23');
  });

  it('was due today once the hour has come, and yesterday before it', () => {
    expect(lastDue(new Date(2026, 4, 10, 9, 30), 8)).toEqual(new Date(2026, 4, 10, 8));
    expect(lastDue(new Date(2026, 4, 10, 7, 59), 8)).toEqual(new Date(2026, 4, 9, 8));
  });
});

describe.skipIf(!probe.reachable)('the daily message', () => {
  let db: Database;
  let schema: typeof ClewwikiDb;
  let drizzle: typeof DrizzleOrm;
  let digest: typeof Digest;
  const tag = `digest-${randomUUID().slice(0, 8)}`;
  let workspaceId = '';
  let spaceId = '';
  let reader: TestAccount;
  let writer: TestAccount;
  let pageId = '';

  /** Other suites leave accounts behind; only this one's messages are looked at. */
  const run = async (now: Date, fail = false): Promise<MailMessage[]> => {
    const out: MailMessage[] = [];
    await digest.sendDueDigests(now, async (message) => {
      if (message.to !== reader.email) return;
      if (fail) throw new Error('refused');
      out.push(message);
    });
    return out;
  };
  const mention = async (at: Date) => {
    const [comment] = await db
      .insert(schema.pageComments)
      .values({
        workspaceId,
        spaceId,
        pageId,
        body: 'SECRET words for @reader',
        authorType: 'user',
        authorId: writer.userId,
        authorLabel: 'Writer',
        createdAt: at,
      })
      .returning({ id: schema.pageComments.id });
    await db
      .insert(schema.mentions)
      .values({ workspaceId, commentId: comment!.id, actorType: 'user', actorId: reader.userId, createdAt: at });
  };
  const day = (days: number, hour = 9): Date => {
    const at = new Date();
    at.setDate(at.getDate() + days);
    at.setHours(hour, 0, 0, 0);
    return at;
  };

  beforeAll(async () => {
    schema = await import('@clewwiki/db');
    drizzle = await import('drizzle-orm');
    digest = await import('@/lib/mail/digest');
    db = schema.getDatabase();
    const [workspace] = await db.insert(schema.workspaces).values({ name: tag, slug: tag }).returning({ id: schema.workspaces.id });
    workspaceId = workspace!.id;
    reader = await createTestAccount({ db, schema, workspaceId, role: 'editor', tag: `${tag}r` });
    writer = await createTestAccount({ db, schema, workspaceId, role: 'editor', tag: `${tag}w` });
    await db.update(schema.users).set({ emailVerified: true }).where(drizzle.eq(schema.users.id, reader.userId));
    const { createSpace } = await import('@/lib/spaces/service');
    const { createPage } = await import('@/lib/pages/service');
    const actor = { type: 'user' as const, id: writer.userId };
    const space = await createSpace({ workspaceId, key: 'MAIL', name: 'Mail', actor } as never);
    spaceId = space.id;
    const page = await createPage({ workspaceId, spaceId, title: 'Refunds\nBcc: x@example.com', contentMd: 'text', actor } as never);
    pageId = (page as unknown as { id: string }).id;
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await db.delete(schema.workspaces).where(drizzle.eq(schema.workspaces.id, workspaceId));
    await db.delete(schema.users).where(drizzle.inArray(schema.users.id, [reader.userId, writer.userId]));
  });

  it('tells once a day who and where, and not what was written', async () => {
    await mention(day(1, 7));
    const [message, ...rest] = await run(day(1));
    expect(rest).toEqual([]);
    expect(message?.subject).toBe('clewwiki: 1 unread item');
    expect(message?.text).toContain('you were mentioned');
    expect(message?.text).toContain('Refunds Bcc: x@example.com\n');
    expect(message?.text).toContain(`/spaces/MAIL/`);
    expect(message?.text).toContain('/settings/account#mail');
    expect(message?.text).not.toContain('SECRET');
    expect(await run(day(1, 10))).toEqual([]);
  });

  it('says nothing the next day when nothing is new', async () => {
    expect(await run(day(2))).toEqual([]);
  });

  it('writes in the language of the person and makes up for a failed day', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await digest.rememberMailLocale(reader.userId, 'ru');
    await mention(day(3, 7));
    expect(await run(day(3), true)).toEqual([]);
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
    expect(await run(day(3, 10))).toEqual([]);
    const [message] = await run(day(4));
    expect(message?.subject).toBe('clewwiki: 1 непрочитанное');
    expect(message?.text).toContain('вас упомянули');
  });

  it('leaves out what was read, what they may no longer see, and people who turned it off', async () => {
    const { markInboxRead } = await import('@/lib/inbox/service');
    const actor = { type: 'user' as const, id: reader.userId };
    await mention(day(5, 6));
    await db.update(schema.spaces).set({ restricted: true } as never).where(drizzle.eq(schema.spaces.id, spaceId));
    expect(await run(day(5))).toEqual([]);
    await db.update(schema.spaces).set({ restricted: false } as never).where(drizzle.eq(schema.spaces.id, spaceId));

    await mention(day(6, 6));
    await digest.setDigestEnabled(reader.userId, false);
    expect(await digest.digestEnabled(reader.userId)).toBe(false);
    expect(await run(day(6))).toEqual([]);
    await digest.setDigestEnabled(reader.userId, true, day(6, 11));
    expect(await run(day(7))).toEqual([]);

    await mention(day(8, 6));
    await markInboxRead(workspaceId, actor, day(8, 7), day(8, 7));
    expect(await run(day(8))).toEqual([]);
  });
});
