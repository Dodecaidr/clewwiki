import { randomBytes, randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SqlClient } from '@clewwiki/db';

import { databaseUrl, prepareTestDatabase } from './helpers/database';

/**
 * Migration `0024` run against a database from before roles in a space and
 * owners of a token. An upgrade must not change what anybody can reach: a token
 * is given an owner only where that owner can do everything a token can, and
 * nobody is let do anything new.
 *
 * Creates a database of its own, and skips where the test role may not.
 */

const probe = await prepareTestDatabase();
const name = `clewwiki_roles_${randomBytes(4).toString('hex')}`;

async function onServer(statement: string): Promise<string | null> {
  const { createDatabase } = await import('@clewwiki/db');
  const client = createDatabase(databaseUrl, { max: 1 }).sql;
  try {
    await client.unsafe(statement);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  } finally {
    await client.end({ timeout: 5 });
  }
}

const refusal = probe.reachable ? await onServer(`create database ${name}`) : (probe.reason ?? 'unreachable');
if (refusal !== null) console.warn(`[integration] skipping roles migration suite: ${refusal}`);

const MIGRATIONS = fileURLToPath(new URL('../../../packages/db/drizzle', import.meta.url));

describe.skipIf(refusal !== null)('migration 0024 on an existing database', () => {
  let sql: SqlClient;
  let before = '';
  const workspace = randomUUID();
  const other = randomUUID();
  const space = randomUUID();

  async function token(label: string, createdBy: string | null, revoked = false): Promise<void> {
    await sql`
      insert into agent_tokens (workspace_id, name, prefix, token_hash, scopes, created_by, revoked_at)
      values (${workspace}, ${label}, ${`p-${label}`}, 'x', '["pages:read","pages:write","audit:read"]'::jsonb,
              ${createdBy}, ${revoked ? new Date().toISOString() : null})
    `;
  }

  beforeAll(async () => {
    const { createDatabase, runMigrations } = await import('@clewwiki/db');
    before = mkdtempSync(path.join(tmpdir(), 'clewwiki-migrations-before-'));
    cpSync(MIGRATIONS, before, { recursive: true });
    const journalPath = path.join(before, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: Array<{ idx: number }> };
    journal.entries = journal.entries.filter((entry) => entry.idx < 24);
    writeFileSync(journalPath, JSON.stringify(journal));

    const url = new URL(databaseUrl);
    url.pathname = `/${name}`;
    await runMigrations(url.toString(), before);
    sql = createDatabase(url.toString(), { max: 1 }).sql;

    await sql`insert into workspaces (id, name, slug) values (${workspace}, 'One', 'one'), (${other}, 'Two', 'two')`;
    for (const id of ['boss', 'demoted', 'elsewhere', 'writer']) {
      await sql`insert into "user" (id, name, email, email_verified) values (${id}, ${id}, ${`${id}@example.test`}, false)`;
    }
    await sql`
      insert into memberships (workspace_id, user_id, role) values
        (${workspace}, 'boss', 'admin'), (${workspace}, 'demoted', 'viewer'),
        (${other}, 'elsewhere', 'admin'), (${workspace}, 'writer', 'editor')
    `;
    await sql`insert into spaces (id, workspace_id, key, name, restricted) values (${space}, ${workspace}, 'SEC', 'Sec', true)`;
    await sql`insert into space_members (space_id, user_id, workspace_id, added_by) values (${space}, 'writer', ${workspace}, 'boss')`;
    await token('boss', 'boss');
    await token('demoted', 'demoted');
    await token('elsewhere', 'elsewhere');
    await token('orphan', null);
    await token('revoked', 'boss', true);

    await runMigrations(url.toString());
  });

  afterAll(async () => {
    await sql?.end({ timeout: 5 });
    if (before) rmSync(before, { recursive: true, force: true });
    await onServer(`drop database if exists ${name} with (force)`);
  });

  it('gives an owner only to working tokens of somebody who runs this workspace', async () => {
    const rows = await sql<Array<{ name: string; binding: string; owner_id: string | null }>>`
      select name, binding, owner_id from agent_tokens order by name
    `;
    expect(rows.map((row) => [row.name, row.binding, row.owner_id])).toEqual([
      ['boss', 'owner', 'boss'],
      ['demoted', 'standalone', null],
      ['elsewhere', 'standalone', null],
      ['orphan', 'standalone', null],
      ['revoked', 'standalone', null],
    ]);
  });

  it('keeps everybody writing where they wrote, and lets nobody do anything new', async () => {
    expect((await sql`select role from space_members`).map((row) => row.role)).toEqual(['editor']);
    expect((await sql`select default_role, restricted from spaces`)[0]).toMatchObject({
      default_role: 'editor',
      restricted: true,
    });
    const allowed = await sql`select 1 from memberships where can_create_spaces or can_connect_agents`;
    expect(allowed).toHaveLength(0);
  });
});
