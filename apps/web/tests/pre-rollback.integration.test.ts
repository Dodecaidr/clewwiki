import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type * as ClewwikiDb from '@clewwiki/db';
import type { DatabaseHandle } from '@clewwiki/db';
import { sql } from 'drizzle-orm';

import { databaseUrl, prepareTestDatabase } from './helpers/database';

/**
 * `clewwiki pre-rollback` in a database of its own: the command is about a whole
 * instance, and must not be let loose on whatever else the test database holds.
 *
 * The rule 0.9.0 applied is written out here — a writer writes in every space
 * they see, an administrator's token does what its scopes say — and what people
 * could do under it afterwards is compared with what they may do now.
 */
const probe = await prepareTestDatabase();
if (!probe.reachable) console.warn(`[integration] skipping pre-rollback suite: ${probe.reason}`);

type Space = 'OPEN' | 'READ' | 'MIXED' | 'SHUT';
type Name = 'boss' | 'writer' | 'helper' | 'reader' | 'careful';

describe.skipIf(!probe.reachable)('clewwiki pre-rollback', () => {
  const name = `clewwiki_rollback_${randomUUID().slice(0, 8)}`;
  const url = databaseUrl === '' ? '' : Object.assign(new URL(databaseUrl), { pathname: `/${name}` }).toString();
  let schema: typeof ClewwikiDb;
  let server: DatabaseHandle;
  let own: DatabaseHandle;
  let workspaceId = '';

  const command = async (...args: string[]) =>
    (await promisify(execFile)(process.execPath, ['../../docker/clewwiki.mjs', 'pre-rollback', ...args], {
      env: { ...process.env, DATABASE_URL: url },
    })).stdout;

  /** Who sees and who writes in each space, by the rule of the version asked about. */
  async function access(version: 'now' | '0.9.0') {
    const rows = await own.db.execute<{ who: string; space: string; role: string; restricted: boolean; standard: string; held: string | null }>(sql`
      select m.user_id as who, s.key as space, m.role, s.restricted, s.default_role as standard, sm.role as held
      from memberships m join spaces s on s.workspace_id = m.workspace_id
      left join space_members sm on sm.space_id = s.id and sm.user_id = m.user_id`);
    const sees: string[] = [];
    const writes: string[] = [];
    for (const row of rows) {
      const key = `${row.who} ${row.space}`;
      const visible = row.role === 'admin' || !row.restricted || row.held !== null;
      if (visible) sees.push(key);
      const mayWrite = version === '0.9.0' || row.role === 'admin' || (row.held ?? row.standard) !== 'viewer';
      if (visible && row.role !== 'viewer' && mayWrite) writes.push(key);
    }
    return { sees: sees.sort(), writes: writes.sort() };
  }

  const liveTokens = async () =>
    (await own.db.execute<{ name: string }>(sql`select name from agent_tokens where revoked_at is null order by name`)).map((row) => row.name);

  beforeAll(async () => {
    schema = await import('@clewwiki/db');
    server = schema.createDatabase(databaseUrl, { max: 1 });
    await server.db.execute(sql.raw(`create database ${name}`));
    await schema.runMigrations(url);
    own = schema.createDatabase(url, { max: 2 });
    const { db } = own;

    const [workspace] = await db.insert(schema.workspaces).values({ name: 'Team', slug: 'team' }).returning();
    workspaceId = workspace!.id;
    const [role] = await db
      .insert(schema.customRoles)
      .values({ workspaceId, name: 'Careful', base: 'editor', canComment: true, canDelete: false, canCreateSpaces: true, canConnectAgents: true })
      .returning();
    const people: Array<[Name, 'admin' | 'editor' | 'viewer']> = [
      ['boss', 'admin'],
      ['writer', 'editor'],
      ['helper', 'editor'],
      ['reader', 'viewer'],
      ['careful', 'editor'],
    ];
    for (const [id, held] of people) {
      await db.insert(schema.users).values({ id, name: id, email: `${id}@example.com` });
      await db.insert(schema.memberships).values({
        workspaceId,
        userId: id,
        role: held,
        ...(id === 'careful' ? { customRoleId: role!.id, canDelete: false, canCreateSpaces: true, canConnectAgents: true } : {}),
        ...(id === 'writer' ? { canConnectAgents: true } : {}),
      });
    }
    const spaces: Array<[Space, boolean, 'editor' | 'viewer', Array<[Name, 'admin' | 'editor' | 'viewer']>]> = [
      ['OPEN', false, 'editor', []],
      ['READ', false, 'viewer', [['helper', 'editor']]],
      ['MIXED', false, 'editor', [['writer', 'viewer']]],
      ['SHUT', true, 'editor', [['writer', 'viewer'], ['helper', 'admin']]],
    ];
    for (const [key, restricted, defaultRole, members] of spaces) {
      const [space] = await db.insert(schema.spaces).values({ workspaceId, key, name: key, restricted, defaultRole }).returning();
      for (const [userId, held] of members) {
        await db.insert(schema.spaceMembers).values({ spaceId: space!.id, userId, workspaceId, addedBy: 'boss', role: held });
      }
    }
    const token = (label: string, ownerId: string | null, binding: 'owner' | 'standalone') => ({
      workspaceId,
      name: label,
      prefix: label,
      tokenHash: label,
      scopes: ['pages:read', 'pages:write'],
      createdBy: 'boss',
      ownerId,
      binding,
    });
    await db.insert(schema.agentTokens).values([
      token('of-boss', 'boss', 'owner'),
      token('of-writer', 'writer', 'owner'),
      token('of-nobody', null, 'owner'),
      token('old', null, 'standalone'),
    ]);
  });

  afterAll(async () => {
    await own?.sql.end({ timeout: 5 });
    if (server) {
      await server.db.execute(sql.raw(`drop database if exists ${name} with (force)`));
      await server.sql.end({ timeout: 5 });
    }
  });

  it('only says what it would do, until told to do it', async () => {
    const before = await access('now');
    const said = await command();
    expect(said).toContain('Nothing has been changed');
    expect(said).toContain('careful <careful@example.com> becomes a reader');
    expect(said).toMatch(/Space READ of Team is hidden from writer,/);
    expect(said).toContain('"of-writer" is revoked');
    expect(said).not.toContain('"of-boss"');
    expect(await access('now')).toEqual(before);
    expect(await liveTokens()).toHaveLength(4);
    await expect(command('--yess')).rejects.toMatchObject({ stderr: expect.stringContaining('Unknown option') });
  });

  it('leaves nobody with more under 0.9.0 than they had', async () => {
    const before = await access('now');
    // Without the command the older version does widen: the test would be empty otherwise.
    expect((await access('0.9.0')).writes.filter((key) => !before.writes.includes(key))).not.toEqual([]);

    expect(await command('--yes')).toContain('Done.');
    const after = await access('0.9.0');
    expect(after.writes.filter((key) => !before.writes.includes(key))).toEqual([]);
    expect(after.sees.filter((key) => !before.sees.includes(key))).toEqual([]);
    // Writers keep writing where they wrote, and readers keep reading everything.
    expect(before.writes.filter((key) => !after.writes.includes(key) && !key.startsWith('careful'))).toEqual([]);
    expect(before.sees.filter((key) => key.startsWith('reader') && !after.sees.includes(key))).toEqual([]);
    expect(await liveTokens()).toEqual(['of-boss', 'old']);
  });

  it('keeps what was there in the audit log, and has nothing to do twice', async () => {
    const kept = await own.db.execute<{ metadata: Record<string, unknown> }>(
      sql`select metadata from audit_log where action = 'rollback.narrowed' and metadata->>'space' = 'READ'`,
    );
    expect(kept[0]?.metadata).toMatchObject({ before: { restricted: false, default_role: 'viewer', members: { helper: 'editor' } } });
    expect(await command('--yes')).toContain('Nobody would gain any rights');
  });

  it('hands the server over, and never leaves it with nobody', async () => {
    const run = async (...args: string[]) =>
      (await promisify(execFile)(process.execPath, ['../../docker/clewwiki.mjs', 'instance-admin', ...args], {
        env: { ...process.env, DATABASE_URL: url },
      })).stdout;
    const people = await own.db.execute<{ id: string; email: string }>(sql`select id, email from "user" order by email limit 2`);
    const [first, second] = [people[0]!, people[1]!];
    await own.db.execute(sql`delete from instance_admins`);
    await expect(run('--revoke', first.email)).rejects.toMatchObject({ stderr: expect.stringContaining('Unknown option') });
    expect(await run(first.email)).toContain('now runs this server');
    expect(await run(first.email)).toContain('already runs');
    await expect(run(first.email, '--remove')).rejects.toMatchObject({ stderr: expect.stringContaining('the only one') });
    await run(second.email);
    await run(first.email, '--remove');
    const left = await own.db.execute<{ user_id: string }>(sql`select user_id from instance_admins`);
    expect(left.map((row) => row.user_id)).toEqual([second.id]);
  });
});
