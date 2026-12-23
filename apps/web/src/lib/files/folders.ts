import 'server-only';

import { and, eq, isNull, sql } from 'drizzle-orm';
import type { AnyColumn, SQL } from 'drizzle-orm';
import { pageFiles, spaceFolders } from '@clewwiki/db';

import { recordAudit } from '../audit';
import { getDatabase } from '../db';
import { PageServiceError } from '../pages/errors';
import { checkFolder } from './service';
import type { FileActor, FileHome, Tx } from './service';

/**
 * The folders of a space's files. A file names its folder as text, and
 * `space_folders` keeps the ones that have nothing in them, so a folder is
 * there from the moment it is made until somebody deletes it.
 */

export interface SpaceFolder {
  folder: string;
  /** Files right in it. */
  count: number;
  /** Files in it and in every folder below it. */
  total: number;
}

/** True for `folder` itself and for everything below it, in any case. */
export function within(column: AnyColumn, folder: string): SQL {
  if (folder === '') return sql`true`;
  return sql`(lower(${column}) = lower(${folder}) or starts_with(lower(${column}), lower(${folder}) || '/'))`;
}

const lockKey = (spaceId: string) => sql`hashtextextended(${`folders:${spaceId}`}, 0)`;

/**
 * Taken first by whatever puts a file into a folder. Uploads share it; a
 * folder being renamed or deleted takes it alone, so no file lands in the old
 * path while its folder is moving away.
 */
export async function holdFolders(tx: Tx, home: FileHome): Promise<void> {
  if ('pageId' in home) return;
  await tx.execute(sql`select pg_advisory_xact_lock_shared(${lockKey(home.spaceId)})`);
}

async function lockFolders(tx: Tx, spaceId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(${lockKey(spaceId)})`);
}

/** Keeps the folder a file goes into, and those above it. */
export async function registerFolder(tx: Tx, workspaceId: string, home: FileHome): Promise<void> {
  if ('pageId' in home || home.folder === '') return;
  const parts = home.folder.split('/');
  await tx
    .insert(spaceFolders)
    .values(parts.map((_, index) => ({ workspaceId, spaceId: home.spaceId, path: parts.slice(0, index + 1).join('/') })))
    .onConflictDoNothing();
}

function comparePaths(a: string, b: string): number {
  const left = a.split('/');
  const right = b.split('/');
  for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
    const order = left[index]!.localeCompare(right[index]!, undefined, { numeric: true, sensitivity: 'accent' });
    if (order !== 0) return order;
  }
  return left.length - right.length;
}

/** Every folder of a space, a parent right before what is in it; `''` stands for the top. */
export async function listSpaceFolders(workspaceId: string, spaceId: string, tx?: Tx): Promise<SpaceFolder[]> {
  const db = tx ?? getDatabase();
  const kept = await db
    .select({ folder: spaceFolders.path })
    .from(spaceFolders)
    .where(and(eq(spaceFolders.workspaceId, workspaceId), eq(spaceFolders.spaceId, spaceId)));
  const used = await db
    .select({ folder: sql<string>`min(${pageFiles.folder})`, count: sql<number>`count(*)`.mapWith(Number) })
    .from(pageFiles)
    .where(and(eq(pageFiles.workspaceId, workspaceId), eq(pageFiles.spaceId, spaceId), isNull(pageFiles.deletedAt)))
    .groupBy(sql`lower(${pageFiles.folder})`);

  const folders = new Map<string, SpaceFolder>();
  for (const row of [...kept.map((entry) => ({ ...entry, count: 0 })), ...used]) {
    const parts = row.folder === '' ? [] : row.folder.split('/');
    for (let depth = 0; depth <= parts.length; depth += 1) {
      const folder = parts.slice(0, depth).join('/');
      const known = folders.get(folder.toLowerCase()) ?? { folder, count: 0, total: 0 };
      known.total += row.count;
      if (depth === parts.length) known.count += row.count;
      folders.set(folder.toLowerCase(), known);
    }
  }
  return [...folders.values()].sort((a, b) =>
    a.folder === '' ? -1 : b.folder === '' ? 1 : comparePaths(a.folder, b.folder),
  );
}

interface FolderInput {
  workspaceId: string;
  spaceId: string;
  path: string;
  actor: FileActor;
}

function checkPath(raw: string): string {
  const path = checkFolder(raw);
  if (path === '') throw new PageServiceError('validation', 'A folder needs a name', { folder: raw });
  return path;
}

async function findFolder(tx: Tx, input: { workspaceId: string; spaceId: string }, path: string) {
  const folders = await listSpaceFolders(input.workspaceId, input.spaceId, tx);
  return folders.find((entry) => entry.folder.toLowerCase() === path.toLowerCase());
}

const taken = (path: string) =>
  new PageServiceError('conflict', 'There is already a folder with this name here', { reason: 'name_taken', folder: path });

async function audit(tx: Tx, input: FolderInput, action: string, metadata: Record<string, unknown>): Promise<void> {
  await recordAudit(
    {
      workspaceId: input.workspaceId,
      actorType: input.actor.type,
      actorId: input.actor.id,
      action,
      target: input.spaceId,
      metadata,
    },
    tx,
  );
}

/** Makes an empty folder, with those above it. `409` when it is there already. */
export async function createFolder(input: FolderInput): Promise<string> {
  const path = checkPath(input.path);
  await getDatabase().transaction(async (tx) => {
    await lockFolders(tx, input.spaceId);
    if (await findFolder(tx, input, path)) throw taken(path);
    await registerFolder(tx, input.workspaceId, { spaceId: input.spaceId, folder: path });
    await audit(tx, input, 'folder.created', { folder: path });
  });
  return path;
}

/**
 * Renames a folder or moves it under another, with everything below it. The
 * files keep their ids, so links to them go on working. What is in the trash
 * moves as well, to come back to where its folder is now.
 */
export async function moveFolder(input: FolderInput & { to: string }): Promise<string> {
  const from = checkPath(input.path);
  const to = checkPath(input.to);
  await getDatabase().transaction(async (tx) => {
    await lockFolders(tx, input.spaceId);
    const source = await findFolder(tx, input, from);
    if (!source) throw new PageServiceError('not_found', 'Folder not found');
    const same = from.toLowerCase() === to.toLowerCase();
    if (!same && to.toLowerCase().startsWith(`${from.toLowerCase()}/`)) {
      throw new PageServiceError('validation', 'A folder cannot be moved into itself', { folder: to });
    }
    if (!same && (await findFolder(tx, input, to))) throw taken(to);

    // Checked for every folder below: a move can take a deep one past the limit.
    for (const entry of await listSpaceFolders(input.workspaceId, input.spaceId, tx)) {
      if (entry.folder.toLowerCase().startsWith(`${from.toLowerCase()}/`)) checkFolder(to + entry.folder.slice(from.length));
    }
    const moved = (column: AnyColumn) => sql`${to}::text || substr(${column}, ${from.length + 1}::int)`;
    await tx
      .update(spaceFolders)
      .set({ path: moved(spaceFolders.path) })
      .where(and(eq(spaceFolders.spaceId, input.spaceId), within(spaceFolders.path, from)));
    await tx
      .update(pageFiles)
      .set({ folder: moved(pageFiles.folder) })
      .where(and(eq(pageFiles.spaceId, input.spaceId), within(pageFiles.folder, from)));
    await registerFolder(tx, input.workspaceId, { spaceId: input.spaceId, folder: to });
    await audit(tx, input, 'folder.moved', { from: source.folder, folder: to });
  });
  return to;
}

/**
 * Deletes a folder with those below it. Its files go to the trash one by one,
 * each to be restored on its own; restoring one brings its folder back.
 */
export async function deleteFolder(input: FolderInput): Promise<{ files: number }> {
  const path = checkPath(input.path);
  return getDatabase().transaction(async (tx) => {
    await lockFolders(tx, input.spaceId);
    if (!(await findFolder(tx, input, path))) throw new PageServiceError('not_found', 'Folder not found');
    const files = await tx
      .update(pageFiles)
      .set({
        deletedAt: new Date(),
        deletedByType: input.actor.type,
        deletedById: input.actor.id,
        deletedByLabel: input.actor.label,
      })
      .where(and(eq(pageFiles.spaceId, input.spaceId), isNull(pageFiles.deletedAt), within(pageFiles.folder, path)))
      .returning({ id: pageFiles.id, name: pageFiles.name, versions: pageFiles.latestVersion });
    await tx.delete(spaceFolders).where(and(eq(spaceFolders.spaceId, input.spaceId), within(spaceFolders.path, path)));
    for (const file of files) {
      await recordAudit(
        {
          workspaceId: input.workspaceId,
          actorType: input.actor.type,
          actorId: input.actor.id,
          action: 'file.deleted',
          target: file.id,
          metadata: { pageId: null, name: file.name, versions: file.versions },
        },
        tx,
      );
    }
    await audit(tx, input, 'folder.deleted', { folder: path, files: files.length });
    return { files: files.length };
  });
}
