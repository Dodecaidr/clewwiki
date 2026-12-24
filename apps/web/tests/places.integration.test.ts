import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as ClewwikiDb from '@clewwiki/db';
import type { Database } from '@clewwiki/db';
import type * as DrizzleOrm from 'drizzle-orm';

import { databaseUrl, prepareTestDatabase } from './helpers/database';
import { createTestAccount } from './helpers/session';
import type { TestAccount } from './helpers/session';

const probe = await prepareTestDatabase();

if (!probe.reachable) {
  console.warn(`[integration] skipping places suite: ${probe.reason}`);
}

process.env.DATABASE_URL = databaseUrl;
process.env.BETTER_AUTH_SECRET ??= 'integration-test-secret-value-not-used-in-production';
process.env.BETTER_AUTH_URL ??= 'http://localhost:3000';
process.env.AGENT_TOKEN_RATE_LIMIT_MAX ??= '10000';

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const BASE = 'http://localhost:3000';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type JsonRecord = Record<string, any>;
type Caller = string | TestAccount;
type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;

const bytesOf = (value: string) => new TextEncoder().encode(value);

describe.skipIf(!probe.reachable)('where pages and files are', () => {
  let db: Database;
  let schema: typeof ClewwikiDb;
  let drizzle: typeof DrizzleOrm;
  let filesDir = '';

  const suiteTag = `places-${randomUUID().slice(0, 8)}`;
  let workspaceId = '';
  let admin: TestAccount;
  let author: TestAccount;
  let other: TestAccount;
  let viewer: TestAccount;
  const userIds: string[] = [];
  let agent = '';

  type Answer = { status: number; body: JsonRecord; headers: Headers; bytes: Uint8Array };

  function credentials(caller: Caller): Record<string, string> {
    return typeof caller === 'string' ? { Authorization: `Bearer ${caller}` } : { cookie: caller.cookie, origin: BASE };
  }

  async function run(module: string, method: string, request: Request, params: Record<string, string>): Promise<Answer> {
    const route = (await import(/* @vite-ignore */ `@/app/api/v1/${module}/route`)) as Record<string, Handler>;
    const response = await route[method]!(request, { params: Promise.resolve(params) });
    const bytes = new Uint8Array(await response.arrayBuffer());
    let body: JsonRecord = {};
    try {
      body = JSON.parse(new TextDecoder().decode(bytes)) as JsonRecord;
    } catch {
      body = {};
    }
    return { status: response.status, body, headers: response.headers, bytes };
  }

  function json(module: string, method: string, caller: Caller, target: string, params: Record<string, string> = {}, payload?: unknown) {
    const headers = { ...credentials(caller), 'Content-Type': 'application/json' };
    return run(module, method, new Request(`${BASE}${target}`, { method, headers, ...(payload === undefined ? {} : { body: JSON.stringify(payload) }) }), params);
  }

  function upload(caller: Caller, name: string, bytes: string, folder?: string, space = 'MAIN') {
    const body = bytesOf(bytes);
    const query = folder === undefined ? '' : `?folder=${encodeURIComponent(folder)}`;
    const request = new Request(`${BASE}/api/v1/spaces/${space}/files/${encodeURIComponent(name)}${query}`, {
      method: 'PUT',
      headers: { ...credentials(caller), 'Content-Type': 'application/octet-stream', 'Content-Length': String(body.byteLength) },
      body: body.slice().buffer as ArrayBuffer,
    });
    return run('spaces/[key]/files/[name]', 'PUT', request, { key: space, name });
  }

  async function makePage(title: string, parentId?: string, caller: Caller = author): Promise<string> {
    const made = await json('pages', 'POST', caller, '/api/v1/pages', {}, {
      space: 'MAIN',
      title,
      body: `${title} wordmarker
`,
      ...(parentId === undefined ? {} : { parent_id: parentId }),
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    return made.body.page_id as string;
  }

  const on = (verb: string, method: string, caller: Caller, id: string, payload?: unknown) =>
    json(`pages/[id]${verb}`, method, caller, `/api/v1/pages/${id}${verb}`, { id }, payload);
  const trash = async (caller: Caller) =>
    (await json('spaces/[key]/trash', 'GET', caller, '/api/v1/spaces/MAIN/trash', { key: 'MAIN' })).body.items as JsonRecord[];
  async function children(parentId?: string): Promise<string[]> {
    const query = parentId === undefined ? 'space=MAIN' : `parent_id=${parentId}`;
    const answer = await run('pages', 'GET', new Request(`${BASE}/api/v1/pages?${query}`, { headers: credentials(author) }), {});
    return (answer.body.nodes as JsonRecord[]).map((node) => node.title as string);
  }
  async function found(query: string): Promise<string[]> {
    const answer = await run('search', 'GET', new Request(`${BASE}/api/v1/search?space=MAIN&limit=50&${query}`, { headers: credentials(author) }), {});
    return (answer.body.results as JsonRecord[]).map((hit) => hit.title as string);
  }
  const ofFile = (method: string, caller: Caller, fileId: string, payload?: unknown) =>
    json('files/[fileId]', method, caller, `/api/v1/files/${fileId}`, { fileId }, payload);

  async function seedToken(name: string, scopes: string[]): Promise<string> {
    const { generateAgentToken } = await import('@/lib/agent-token-crypto');
    const generated = generateAgentToken();
    await db.insert(schema.agentTokens).values({ workspaceId, name, prefix: generated.prefix, tokenHash: generated.tokenHash, scopes, spaceIds: null });
    return generated.token;
  }

  beforeAll(async () => {
    filesDir = await mkdtemp(path.join(tmpdir(), 'clewwiki-places-it-'));
    process.env.FILES_DRIVER = 'local';
    process.env.FILES_DIR = filesDir;
    schema = await import('@clewwiki/db');
    drizzle = await import('drizzle-orm');
    db = schema.getDatabase();
    const [workspace] = await db.insert(schema.workspaces).values({ name: suiteTag, slug: `${suiteTag}-ws` }).returning();
    workspaceId = workspace!.id;
    await db.insert(schema.spaces).values([
      { workspaceId, key: 'MAIN', name: 'Main' },
      { workspaceId, key: 'SIDE', name: 'Side' },
    ]);
    admin = await createTestAccount({ db, schema, workspaceId, role: 'admin', tag: `${suiteTag}-a` });
    author = await createTestAccount({ db, schema, workspaceId, role: 'editor', tag: `${suiteTag}-b` });
    other = await createTestAccount({ db, schema, workspaceId, role: 'editor', tag: `${suiteTag}-c` });
    viewer = await createTestAccount({ db, schema, workspaceId, role: 'viewer', tag: `${suiteTag}-d` });
    userIds.push(admin.userId, author.userId, other.userId, viewer.userId);
    agent = await seedToken('ci', ['pages:read', 'pages:write', 'pages:delete']);
  });

  afterAll(async () => {
    if (!probe.reachable || !schema) return;
    await db.delete(schema.workspaces).where(drizzle.eq(schema.workspaces.id, workspaceId));
    await db.delete(schema.users).where(drizzle.inArray(schema.users.id, userIds));
    await rm(filesDir, { recursive: true, force: true });
    await schema.getDatabaseHandle().sql.end({ timeout: 5 });
  });

  it('keeps the order somebody gave the pages, and puts new ones after', async () => {
    const root = await makePage('Order');
    const a = await makePage('Alpha', root);
    const b = await makePage('Beta', root);
    const c = await makePage('Gamma', root);
    expect(await children(root)).toEqual(['Alpha', 'Beta', 'Gamma']);

    const before = (await on('', 'GET', author, a)).body;
    expect((await on('/place', 'POST', author, c, { after: null })).status).toBe(200);
    expect((await on('/place', 'POST', agent, a, { after: b })).status).toBe(200);
    expect(await children(root)).toEqual(['Gamma', 'Beta', 'Alpha']);
    await makePage('Aardvark', root);
    expect(await children(root)).toEqual(['Gamma', 'Beta', 'Alpha', 'Aardvark']);
    // The order is not a change to the page.
    expect((await on('', 'GET', author, a)).body).toMatchObject({ version: before.version, updated_at: before.updated_at });

    expect((await on('/place', 'POST', author, a, { after: root })).status).toBe(409);
    expect((await on('/place', 'POST', author, a, {})).status).toBe(400);
    expect((await on('/place', 'POST', viewer, a, { after: null })).status).toBe(403);
  });

  it('moves a page under another one, in its place, as a version of the page', async () => {
    const from = await makePage('From');
    const to = await makePage('To');
    const first = await makePage('First', to);
    await makePage('Second', to);
    const moving = await makePage('Moving', from);
    await makePage('Below', moving);

    const placed = await on('/place', 'POST', author, moving, { parent_id: to, after: first });
    expect(placed.status, JSON.stringify(placed.body)).toBe(200);
    expect(placed.body.page).toMatchObject({ path: '/to/moving', parent_id: to, version: 2 });
    expect(await children(to)).toEqual(['First', 'Moving', 'Second']);
    expect(await children(moving)).toEqual(['Below']);
    expect((await on('/place', 'POST', author, to, { parent_id: moving })).status).toBe(400);

    // Held by somebody else: the text is theirs for now, and so is the address.
    const claim = await on('/claims', 'POST', other, moving, {});
    expect(claim.status).toBe(201);
    expect((await on('/place', 'POST', author, moving, { parent_id: from })).status).toBe(409);
  });

  it('archives a subtree: read, not written, not listed and not found', async () => {
    const root = await makePage('Old handbook');
    const child = await makePage('Old chapter', root);
    const { countPagesBelow } = await import('@/lib/pages/places');
    const [row] = await db.select().from(schema.pages).where(drizzle.eq(schema.pages.id, root));
    expect(await countPagesBelow(row!)).toBe(1);
    const done = await on('/archive', 'POST', author, root);
    expect(done.body).toMatchObject({ archived: true, pages_archived: 2 });

    expect(await children()).not.toContain('Old handbook');
    expect(await found('q=wordmarker')).not.toContain('Old chapter');
    expect(await found('q=wordmarker&archived=true')).toContain('Old chapter');
    const read = await on('', 'GET', viewer, child);
    expect(read.status).toBe(200);
    expect(read.body.archived_at).toEqual(expect.any(String));

    const claim = await on('/claims', 'POST', author, child, {});
    if (claim.status === 201) {
      const write = await on('', 'PATCH', author, child, {
        body: 'New\n',
        claim_id: claim.body.claim_id,
        base_content_hash: read.body.content_hash,
      });
      expect(write.status, JSON.stringify(write.body)).toBe(409);
      expect(write.body.error.details.reason).toBe('page_archived');
      await json('claims/[claimId]', 'DELETE', author, `/api/v1/claims/${claim.body.claim_id}`, { claimId: claim.body.claim_id });
    }
    const under = await json('pages', 'POST', author, '/api/v1/pages', {}, { space: 'MAIN', title: 'New', parent_id: root });
    expect(under.status).toBe(409);

    expect((await on('/unarchive', 'POST', author, child)).body.error.details.reason).toBe('parent_archived');
    expect((await on('/unarchive', 'POST', viewer, root)).status).toBe(403);
    expect((await on('/unarchive', 'POST', author, root)).body).toMatchObject({ archived: false, pages_unarchived: 2 });
    expect(await children(root)).toEqual(['Old chapter']);
  });

  it('lists the trash once per deletion, and lets a writer take back only what they deleted', async () => {
    const root = await makePage('Mistake');
    await makePage('Mistake child', root);
    expect((await on('', 'DELETE', author, root)).status).toBe(200);

    const entry = (await trash(author)).find((item) => item.id === root);
    expect(entry).toMatchObject({ type: 'page', title: 'Mistake', pages_below: 1, deleted_by: { type: 'user', id: author.userId } });
    expect((await trash(author)).map((item) => item.title)).not.toContain('Mistake child');
    expect((await json('spaces/[key]/trash', 'GET', viewer, '/api/v1/spaces/MAIN/trash', { key: 'MAIN' })).status).toBe(403);

    expect((await on('/restore', 'POST', other, root, {})).status).toBe(403);
    expect((await on('/restore', 'POST', agent, root, {})).status).toBe(403);
    expect((await on('/restore', 'POST', author, root, {})).body).toMatchObject({ pages_restored: 2, path: '/mistake' });
    expect((await on('/restore', 'POST', author, root, {})).status).toBe(409);
    expect((await trash(author)).map((item) => item.id)).not.toContain(root);
  });

  it('restores to the top of the space when the old place is gone', async () => {
    const parent = await makePage('Gone parent');
    const page = await makePage('Survivor', parent);
    await makePage('Survivor child', page);
    await on('', 'DELETE', author, page);
    await on('', 'DELETE', author, parent);
    await makePage('Survivor');

    const refused = await on('/restore', 'POST', author, page, {});
    expect(refused.status).toBe(409);
    expect(refused.body.error.details.reason).toBe('parent_deleted');
    const restored = await on('/restore', 'POST', author, page, { relocate: true });
    expect(restored.body).toMatchObject({ path: '/survivor-2', pages_restored: 2 });
    expect((await on('', 'GET', author, page)).body.parent_id).toBeNull();
    expect(await children(page)).toEqual(['Survivor child']);
  });

  it('deletes for good only from the trash, only for whoever runs the space, and only what is deleted', async () => {
    const root = await makePage('Doomed');
    const early = await makePage('Doomed earlier', root);
    await on('', 'DELETE', author, early);
    const purge = (caller: Caller, id: string) =>
      json('trash/pages/[id]', 'DELETE', caller, `/api/v1/trash/pages/${id}`, { id });

    expect((await purge(admin, root)).status).toBe(404);
    await on('', 'DELETE', author, root);
    expect((await purge(author, root)).status).toBe(403);
    expect((await purge(agent, root)).status).toBe(403);
    expect((await purge(admin, root)).body).toMatchObject({ pages_deleted: 2 });
    const left = await db.select({ id: schema.pages.id }).from(schema.pages).where(drizzle.inArray(schema.pages.id, [root, early]));
    expect(left).toEqual([]);
  });

  it('keeps files of the space in folders, beside those of its pages', async () => {
    const logo = await upload(author, 'logo.svg', '<svg/>', '/brand/2026/');
    expect(logo.status, JSON.stringify(logo.body)).toBe(201);
    expect(logo.body).toMatchObject({ page_id: null, folder: 'brand/2026', url: `/api/v1/files/${logo.body.file_id}/content` });
    // The same name in the same folder, in any case, is the next version.
    const again = await upload(author, 'LOGO.svg', '<svg><g/></svg>', 'Brand/2026');
    expect(again.body).toMatchObject({ file_id: logo.body.file_id, latest_version: 2 });
    const top = await upload(agent, 'logo.svg', '<svg/>');
    expect(top.body.file_id).not.toBe(logo.body.file_id);
    expect((await upload(viewer, 'no.txt', 'no')).status).toBe(403);
    expect((await upload(author, 'x.txt', 'x', '../up')).status).toBe(400);

    const list = async (query: string) =>
      (await run('spaces/[key]/files', 'GET', new Request(`${BASE}/api/v1/spaces/MAIN/files?${query}`, { headers: credentials(viewer) }), { key: 'MAIN' })).body;
    expect((await list('folder=')).files.map((file: JsonRecord) => file.file_id)).toEqual([top.body.file_id]);
    expect((await list('q=LOG&type=image')).files).toHaveLength(2);
    expect((await list('type=archive')).files).toHaveLength(0);
    expect((await list('limit=1')).next_offset).toBe(1);
    expect((await list('')).folders).toEqual([{ path: 'brand', files: 0 }, { path: 'brand/2026', files: 1 }]);
  });

  it('keeps an empty folder, and renames, moves and deletes one with what is in it', async () => {
    const folder = (method: string, caller: Caller, payload?: unknown, query = '') =>
      json('spaces/[key]/folders', method, caller, `/api/v1/spaces/MAIN/folders${query}`, { key: 'MAIN' }, payload);
    const folders = async () =>
      ((await json('spaces/[key]/files', 'GET', viewer, '/api/v1/spaces/MAIN/files', { key: 'MAIN' })).body.folders as JsonRecord[])
        .filter((entry) => /^(kept|moved|other)/i.test(entry.path as string))
        .map((entry) => [entry.path, entry.files]);

    expect((await folder('POST', author, { path: 'kept/empty' })).body).toEqual({ path: 'kept/empty' });
    expect((await folder('POST', author, { path: 'Kept' })).body.error.details.reason).toBe('name_taken');
    expect((await folder('POST', viewer, { path: 'other' })).status).toBe(403);
    expect((await folder('POST', author, { path: ' / ' })).status).toBe(400);
    expect((await folder('POST', author, { path: '../up' })).status).toBe(400);
    expect(await folders()).toEqual([['kept', 0], ['kept/empty', 0]]);

    const file = (await upload(author, 'deep.txt', 'deep', 'kept/below')).body;
    const id = file.file_id as string;
    const gone = (await upload(author, 'gone.txt', 'gone', 'kept')).body.file_id as string;
    await ofFile('DELETE', author, gone);
    await folder('POST', author, { path: 'other' });
    expect((await folder('PATCH', author, { path: 'kept', to: 'Other' })).status).toBe(409);
    expect((await folder('PATCH', author, { path: 'kept', to: 'kept/below/in' })).status).toBe(400);
    expect((await folder('PATCH', author, { path: 'nowhere', to: 'moved' })).status).toBe(404);
    expect((await folder('PATCH', author, { path: 'kept', to: 'a/b/c/d/e/f/g/h' })).status).toBe(400);
    expect((await folder('PATCH', viewer, { path: 'kept', to: 'moved' })).status).toBe(403);
    expect((await folder('PATCH', author, { path: 'KEPT', to: 'other/Moved' })).body).toEqual({ path: 'other/Moved' });
    expect(await folders()).toEqual([['other', 0], ['other/Moved', 0], ['other/Moved/below', 1], ['other/Moved/empty', 0]]);
    // The same file at the same address; what was in the trash went along.
    expect((await ofFile('GET', author, id)).body).toMatchObject({ folder: 'other/Moved/below', url: file.url });
    expect((await trash(author)).find((item) => item.id === gone)).toMatchObject({ place: 'other/Moved' });

    // Moving the last file out leaves the folder.
    await ofFile('PATCH', author, id, { folder: 'other' });
    expect(await folders()).toContainEqual(['other/Moved/below', 0]);
    // `%` and `_` in a name are letters, not patterns.
    await folder('POST', author, { path: 'other_' });

    expect((await folder('DELETE', viewer, undefined, '?path=other')).status).toBe(403);
    expect((await folder('DELETE', author, undefined, '?path=other')).body).toMatchObject({ files_deleted: 1 });
    expect(await folders()).toEqual([['other_', 0]]);
    expect((await folder('DELETE', author, undefined, '?path=other')).status).toBe(404);
    expect((await json('files/[fileId]/undelete', 'POST', author, `/api/v1/files/${id}/undelete`, { fileId: id })).status).toBe(200);
    expect(await folders()).toEqual([['other', 1], ['other_', 0]]);
  });

  it('renames, moves and attaches a file, and says which pages link to it', async () => {
    const file = (await upload(author, 'plan.pdf', 'plan', 'docs')).body;
    const taken = (await upload(author, 'other.pdf', 'other', 'docs')).body;
    const id = file.file_id as string;
    expect((await ofFile('PATCH', author, id, { name: 'OTHER.pdf' })).status).toBe(409);
    expect((await ofFile('PATCH', author, id, { name: 'roadmap.pdf', folder: 'plans' })).body).toMatchObject({ name: 'roadmap.pdf', folder: 'plans' });
    expect((await ofFile('PATCH', viewer, id, { name: 'x.pdf' })).status).toBe(403);
    expect((await ofFile('PATCH', author, id, {})).status).toBe(400);

    const linking = await json('pages', 'POST', author, '/api/v1/pages', {}, { space: 'MAIN', title: 'Links', body: `[plan](/api/v1/files/${id}/content)\n` });
    expect((await ofFile('GET', author, id)).body.linked_from).toEqual([{ page_id: linking.body.page_id, title: 'Links' }]);

    const page = linking.body.page_id as string;
    expect((await ofFile('PATCH', author, id, { page_id: page })).body).toMatchObject({ page_id: page, folder: null, latest_version: 1 });
    expect((await ofFile('PATCH', author, id, { folder: '' })).body).toMatchObject({ page_id: null, folder: '' });
    // A page of another space is not there for this file.
    const side = await json('pages', 'POST', author, '/api/v1/pages', {}, { space: 'SIDE', title: 'Side' });
    expect((await ofFile('PATCH', author, id, { page_id: side.body.page_id })).status).toBe(404);
    expect(taken.name).toBe('other.pdf');
  });

  it('takes a file back from the trash, unless its name has gone to another', async () => {
    const file = (await upload(author, 'notes.txt', 'one', 'trash')).body;
    const id = file.file_id as string;
    const undelete = (caller: Caller) => json('files/[fileId]/undelete', 'POST', caller, `/api/v1/files/${id}/undelete`, { fileId: id });
    expect((await undelete(author)).status).toBe(404);
    expect((await ofFile('DELETE', author, id)).status).toBe(200);
    expect((await ofFile('GET', author, id)).status).toBe(404);
    expect((await trash(author)).find((item) => item.id === id)).toMatchObject({ type: 'file', place: 'trash', deleted_by: { id: author.userId } });

    const newer = (await upload(author, 'notes.txt', 'two', 'trash')).body;
    expect((await undelete(other)).status).toBe(403);
    expect((await undelete(agent)).status).toBe(403);
    expect((await undelete(author)).body.error.details.reason).toBe('name_taken');
    await ofFile('PATCH', author, newer.file_id as string, { name: 'newer.txt' });
    expect((await undelete(author)).body).toMatchObject({ file_id: id, latest_version: 1 });
  });

  it('hides the files, the trash and the restore of a space from whoever cannot see it', async () => {
    const file = (await upload(author, 'closed.txt', 'closed', undefined, 'SIDE')).body;
    await ofFile('DELETE', author, file.file_id as string);
    await db.update(schema.spaces).set({ restricted: true }).where(drizzle.and(drizzle.eq(schema.spaces.workspaceId, workspaceId), drizzle.eq(schema.spaces.key, 'SIDE')));
    await json('spaces/[key]/members', 'PUT', admin, '/api/v1/spaces/SIDE/members', { key: 'SIDE' }, { user_ids: [author.userId] });
    expect((await json('spaces/[key]/files', 'GET', other, '/api/v1/spaces/SIDE/files', { key: 'SIDE' })).status).toBe(404);
    expect((await json('spaces/[key]/trash', 'GET', other, '/api/v1/spaces/SIDE/trash', { key: 'SIDE' })).status).toBe(404);
    const id = file.file_id as string;
    expect((await json('files/[fileId]/undelete', 'POST', other, `/api/v1/files/${id}/undelete`, { fileId: id })).status).toBe(404);
    expect((await json('trash/files/[fileId]', 'DELETE', other, `/api/v1/trash/files/${id}`, { fileId: id })).status).toBe(404);
  });
});
