import 'server-only';

import { statfs } from 'node:fs/promises';

import { MCP_SERVER_VERSION } from '@clewwiki/mcp-server';
import { sql } from 'drizzle-orm';

import { getDatabase } from './db';
import { getFilesDir, getFilesDriver, getImageMaxUploadMb, getImageStoreMaxMb, isMcpHttpEnabled } from './env';
import { listFailures } from './failures';
import type { Failure } from './failures';
import { fileLimits } from './files/store';
import { mailConfigured } from './mail/settings';
import { readOidcSettings } from './oidc';

const MB = 1024 * 1024;

export interface OrganizationUsage {
  id: string;
  name: string;
  pages: number;
  images: number;
  files: number;
}

export interface ServerStatus {
  version: string;
  node: string;
  startedAt: Date;
  database: { version: string; bytes: number };
  files: { driver: 'local' | 's3' | 'off'; limit: number; upload: number; free: number | null };
  images: { limit: number; upload: number };
  mail: boolean;
  sso: string | null;
  mcp: boolean;
  organizations: OrganizationUsage[];
  failures: Failure[];
}

/** Something about the settings that throws when half of them are set says so elsewhere; here it is "off". */
function orNull<T>(read: () => T): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}

/** Room left where files are written; null when they are not on a disk of ours. */
async function freeBytes(driver: ServerStatus['files']['driver']): Promise<number | null> {
  if (driver !== 'local') return null;
  try {
    const disk = await statfs(getFilesDir());
    return disk.bavail * disk.bsize;
  } catch {
    return null;
  }
}

/** The state of the instance, for its administrators: it names every organization. */
export async function readServerStatus(): Promise<ServerStatus> {
  const db = getDatabase();
  const driver = orNull(getFilesDriver) ?? 'off';
  const [about, usage, free] = await Promise.all([
    db.execute<{ version: string; bytes: string }>(
      sql`select current_setting('server_version') as version, pg_database_size(current_database())::text as bytes`,
    ),
    db.execute<{ id: string; name: string; pages: string; images: string; files: string }>(sql`
      select w.id, w.name,
        (select count(*) from pages p where p.workspace_id = w.id and p.deleted_at is null)::text as pages,
        (select coalesce(sum(i.byte_size), 0) from page_images i where i.workspace_id = w.id)::text as images,
        (select coalesce(sum(f.byte_size), 0) from file_blobs f where f.workspace_id = w.id)::text as files
      from workspaces w
      order by w.created_at
    `),
    freeBytes(driver),
  ]);
  const limits = fileLimits();
  return {
    version: MCP_SERVER_VERSION,
    node: process.versions.node,
    startedAt: new Date(Date.now() - process.uptime() * 1000),
    database: { version: about[0]?.version ?? '', bytes: Number(about[0]?.bytes ?? 0) },
    files: { driver, limit: limits.storeBytes, upload: limits.uploadBytes, free },
    images: { limit: getImageStoreMaxMb() * MB, upload: getImageMaxUploadMb() * MB },
    mail: orNull(mailConfigured) ?? false,
    sso: orNull(readOidcSettings)?.name ?? null,
    mcp: isMcpHttpEnabled(),
    organizations: [...usage].map((row) => ({
      id: row.id,
      name: row.name,
      pages: Number(row.pages),
      images: Number(row.images),
      files: Number(row.files),
    })),
    failures: listFailures(),
  };
}

/** From here on an administrator should do something about the space. */
export const NEARLY_FULL = 0.9;

export function isNearlyFull(used: number, limit: number): boolean {
  return limit > 0 && used / limit >= NEARLY_FULL;
}
