import { createHmac, randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as ClewwikiDb from '@clewwiki/db';
import type { Database } from '@clewwiki/db';
import type * as DrizzleOrm from 'drizzle-orm';

import { chatSafe } from '@/lib/webhooks/events';
import type * as Webhooks from '@/lib/webhooks/service';

import { databaseUrl, prepareTestDatabase } from './helpers/database';
import { createTestAccount } from './helpers/session';
import type { TestAccount } from './helpers/session';

const probe = await prepareTestDatabase();
if (!probe.reachable) console.warn(`[integration] skipping webhook suite: ${probe.reason}`);

process.env.DATABASE_URL = databaseUrl;
process.env.BETTER_AUTH_SECRET ??= 'integration-test-secret-value-not-used-in-production';
process.env.BETTER_AUTH_URL ??= 'http://localhost:3000';

it('cannot be made to call everybody in a chat', () => {
  expect(chatSafe('<!channel>\n@here <https://evil.example|ok>')).toBe('‹!channel› @\u200bhere ‹https://evil.example|ok›');
});

describe.skipIf(!probe.reachable)('the news of a space', () => {
  let db: Database;
  let schema: typeof ClewwikiDb;
  let drizzle: typeof DrizzleOrm;
  let hooks: typeof Webhooks;
  const tag = `hook-${randomUUID().slice(0, 8)}`;
  const address = `https://hooks.example.com/${tag}`;
  let workspaceId = '';
  let spaceId = '';
  let otherSpaceId = '';
  let pageId = '';
  let account: TestAccount;
  let clock = Date.now();

  interface Sent {
    url: string;
    headers: Record<string, string>;
    raw: string;
    body: { text: string; events: Array<{ event: string; title: string; url: string }> };
  }
  /** Moves the clock on past the settling time and runs the sweep. */
  const run = async (status = 200, minutes = 1): Promise<Sent[]> => {
    clock += minutes * 60_000;
    const out: Sent[] = [];
    await hooks.sendDueWebhooks(new Date(clock), async (url, init) => {
      if (url === address) {
        const raw = String(init.body);
        out.push({ url, headers: init.headers as Record<string, string>, raw, body: JSON.parse(raw) as Sent['body'] });
      }
      return new Response('SECRET ANSWER', { status });
    });
    return out;
  };
  const audit = (action: string, target: string) =>
    db.insert(schema.auditLog).values({
      workspaceId,
      actorType: 'user',
      actorId: account.userId,
      action,
      target,
      createdAt: new Date(clock + 1000),
    });
  const scope = () => ({ workspaceId, spaceId, userId: account.userId });

  beforeAll(async () => {
    schema = await import('@clewwiki/db');
    drizzle = await import('drizzle-orm');
    hooks = await import('@/lib/webhooks/service');
    db = schema.getDatabase();
    const [workspace] = await db.insert(schema.workspaces).values({ name: tag, slug: tag }).returning({ id: schema.workspaces.id });
    workspaceId = workspace!.id;
    account = await createTestAccount({ db, schema, workspaceId, role: 'admin', tag });
    const { createSpace } = await import('@/lib/spaces/service');
    const { createPage } = await import('@/lib/pages/service');
    const actor = { type: 'user' as const, id: account.userId };
    spaceId = (await createSpace({ workspaceId, key: 'HOOK', name: 'Hook', actor } as never)).id;
    otherSpaceId = (await createSpace({ workspaceId, key: 'OTHER', name: 'Other', actor } as never)).id;
    const page = await createPage({ workspaceId, spaceId, title: 'Refunds', contentMd: 'SECRET text', actor } as never);
    pageId = (page as unknown as { id: string }).id;
    clock = Date.now() + 60_000;
  });

  afterEach(() => vi.restoreAllMocks());

  afterAll(async () => {
    await db.delete(schema.workspaces).where(drizzle.eq(schema.workspaces.id, workspaceId));
    await db.delete(schema.users).where(drizzle.eq(schema.users.id, account.userId));
  });

  it('refuses an address that is not https, and nothing to report', async () => {
    const save = (url: string, topics = ['pages']) => hooks.saveWebhook({ ...scope(), url, topics, locale: 'en' });
    for (const url of ['http://hooks.example.com/x', 'ftp://x', 'nonsense', '', 'https://a:b@hooks.example.com/']) {
      await expect(save(url), url).rejects.toMatchObject({ code: 'url' });
    }
    await expect(save(address, ['everything'])).rejects.toMatchObject({ code: 'topics' });
    expect(await hooks.readWebhook(spaceId)).toBeNull();
  });

  it('sends what happened, once, signed, without the text of the page', async () => {
    const { secret } = await hooks.saveWebhook({ ...scope(), url: address, topics: ['pages'], locale: 'en' }, new Date(clock));
    expect(secret).toMatch(/^whsec_/);
    const [stored] = await db.select().from(schema.spaceWebhooks).where(drizzle.eq(schema.spaceWebhooks.spaceId, spaceId));
    expect(JSON.stringify(stored)).not.toContain(tag);

    await audit('page.updated', pageId);
    await audit('page.updated', pageId);
    await audit('discussion.opened', randomUUID());
    const [sent, ...rest] = await run();
    expect(rest).toEqual([]);
    expect(sent?.body.events).toHaveLength(1);
    expect(sent?.body.events[0]).toMatchObject({ event: 'page.updated', title: 'Refunds' });
    expect(sent?.body.text).toContain('changed the page “Refunds”');
    expect(sent?.body.text).toContain(`/spaces/HOOK/pages/${pageId}`);
    expect(sent?.raw).not.toContain('SECRET');
    const signed = `${sent?.headers['x-clewwiki-timestamp']}.${sent?.raw}`;
    expect(sent?.headers['x-clewwiki-signature']).toBe(`sha256=${createHmac('sha256', secret!).update(signed).digest('hex')}`);
    expect(await run()).toEqual([]);
  });

  it('keeps the news while the address is down, and gives up in the end', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await audit('page.archived', pageId);
    expect(await run(500)).toHaveLength(1);
    expect(await hooks.readWebhook(spaceId)).toMatchObject({ lastError: 'HTTP 500', enabled: true });
    expect(String(logged.mock.calls[0]?.[0])).not.toContain(tag);
    expect(await run(200, 2)).toEqual([]);
    expect((await run(200, 6))[0]?.body.events[0]?.event).toBe('page.archived');
    expect(await hooks.readWebhook(spaceId)).toMatchObject({ lastError: null });

    await audit('page.unarchived', pageId);
    await run(404);
    clock += 3 * 24 * 60 * 60_000;
    await audit('page.unarchived', pageId);
    await run(404, 10);
    expect(await hooks.readWebhook(spaceId)).toMatchObject({ enabled: false });
    expect(await run(200, 10)).toEqual([]);
  });

  it('says nothing of another space, and starts again from now', async () => {
    const { secret } = await hooks.saveWebhook({ ...scope(), url: '', topics: ['pages'], locale: 'ru' }, new Date(clock));
    expect(secret).toBeNull();
    expect(await run()).toEqual([]);
    const { createPage } = await import('@/lib/pages/service');
    const other = await createPage({
      workspaceId,
      spaceId: otherSpaceId,
      title: 'Hidden',
      contentMd: '',
      actor: { type: 'user', id: account.userId },
    } as never);
    await audit('page.updated', (other as unknown as { id: string }).id);
    expect(await run()).toEqual([]);
    await audit('page.updated', pageId);
    expect((await run())[0]?.body.text).toContain('изменена страница «Refunds»');
  });

  it('sends a test, and never to the inside of the network', async () => {
    const seen: string[] = [];
    await hooks.testWebhook(spaceId, account.userId, async (_url, init) => {
      seen.push(String(init.body));
      return new Response(null, { status: 204 });
    });
    expect(seen[0]).toContain('clewwiki на связи');
    for (const url of ['https://127.0.0.1/x', 'https://169.254.169.254/latest', 'https://[::1]/', 'https://localhost/']) {
      await hooks.saveWebhook({ ...scope(), url, topics: ['pages'], locale: 'en' });
      await expect(hooks.testWebhook(spaceId, account.userId), url).rejects.toMatchObject({ code: 'failed', detail: 'no answer' });
    }
    await hooks.removeWebhook(scope());
    expect(await hooks.readWebhook(spaceId)).toBeNull();
  });
});
