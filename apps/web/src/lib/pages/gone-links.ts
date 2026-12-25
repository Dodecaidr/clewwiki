import 'server-only';

import { inArray } from 'drizzle-orm';
import { pages } from '@clewwiki/db';

import { getDatabase } from '../db';
import { getAuthBaseUrl } from '../env';
import type { GoneLinks } from './markdown';

const PAGE_LINK = /^\/(?:spaces\/[^/]+\/)?pages\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:[/?#]|$)/i;
const ANY_ID = /\/pages\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi;

/**
 * Which links of a text lead to a page that was deleted. A page the reader may
 * not see is not said to be anything: neither that it is there nor that it is
 * gone. One deleted for good has left nothing to tell whether they could, so
 * only somebody who sees every space is told of it.
 */
export async function goneLinks(workspaceId: string, spaceIds: readonly string[] | null, body: string): Promise<GoneLinks | null> {
  const ids = [...new Set([...body.matchAll(ANY_ID)].map((match) => match[1]!.toLowerCase()))];
  if (ids.length === 0) return null;
  const rows = await getDatabase()
    .select({ id: pages.id, workspaceId: pages.workspaceId, spaceId: pages.spaceId, deletedAt: pages.deletedAt })
    .from(pages)
    .where(inArray(pages.id, ids));
  const gone = new Set(spaceIds === null ? ids : []);
  for (const row of rows) {
    const ours = row.workspaceId === workspaceId && (spaceIds === null || spaceIds.includes(row.spaceId));
    if (row.deletedAt !== null && ours) gone.add(row.id);
    else gone.delete(row.id);
  }
  if (gone.size === 0) return null;
  const origin = getAuthBaseUrl().replace(/\/+$/, '');
  return (href) => {
    const path = href.startsWith(`${origin}/`) ? href.slice(origin.length) : href;
    const id = PAGE_LINK.exec(path)?.[1];
    return id !== undefined && gone.has(id.toLowerCase());
  };
}
