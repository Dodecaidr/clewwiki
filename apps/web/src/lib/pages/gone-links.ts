import 'server-only';

import { and, eq, inArray } from 'drizzle-orm';
import { pages } from '@clewwiki/db';

import { getDatabase } from '../db';
import { getAuthBaseUrl } from '../env';
import type { GoneLinks } from './markdown';

const PAGE_LINK = /^\/(?:spaces\/[^/]+\/)?pages\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:[/?#]|$)/i;
const ANY_ID = /\/pages\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi;

/**
 * Which links of a text lead to a page that was deleted. A page the reader may
 * not see is not said to be anything: neither that it is there nor that it is
 * gone.
 */
export async function goneLinks(workspaceId: string, spaceIds: readonly string[] | null, body: string): Promise<GoneLinks | null> {
  const ids = [...new Set([...body.matchAll(ANY_ID)].map((match) => match[1]!.toLowerCase()))];
  if (ids.length === 0) return null;
  const rows = await getDatabase()
    .select({ id: pages.id, spaceId: pages.spaceId, deletedAt: pages.deletedAt })
    .from(pages)
    .where(and(eq(pages.workspaceId, workspaceId), inArray(pages.id, ids)));
  // An id with no row was deleted for good.
  const gone = new Set(ids);
  for (const row of rows) {
    const hidden = spaceIds !== null && !spaceIds.includes(row.spaceId);
    if (row.deletedAt === null || hidden) gone.delete(row.id);
  }
  if (gone.size === 0) return null;
  const origin = getAuthBaseUrl().replace(/\/+$/, '');
  return (href) => {
    const path = href.startsWith(`${origin}/`) ? href.slice(origin.length) : href;
    const id = PAGE_LINK.exec(path)?.[1];
    return id !== undefined && gone.has(id.toLowerCase());
  };
}
