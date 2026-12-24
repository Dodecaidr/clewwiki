import 'server-only';

import { and, eq, inArray } from 'drizzle-orm';
import { agentTokens, pages, spaces } from '@clewwiki/db';
import type { AuditLogRow } from '@clewwiki/db';

import { getDatabase } from './db';
import { resolveActors } from './reviews/service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Actions whose target is a person's account. */
const ABOUT_PEOPLE = new Set(['member', 'two_factor', 'password_reset', 'account', 'access', 'instance_admin']);

export interface AuditLine {
  row: AuditLogRow;
  actorName: string;
  /** What it was done to, as a person would name it; null when the row does not say. */
  subject: string | null;
  /** Where to look at it, when it is a page that is still there. */
  page: { id: string; spaceKey: string } | null;
}

function text(row: AuditLogRow, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = row.metadata?.[key];
    if (typeof value === 'string' && value !== '') return value;
  }
  return null;
}

const pageIdOf = (row: AuditLogRow): string | null => {
  const id = /^(page|collab)\./.test(row.action) ? row.target : text(row, 'pageId', 'page_id');
  return id !== null && UUID.test(id) ? id : null;
};

/** Puts names to the ids in rows of the log, with one query for each kind. */
export async function describeAudit(workspaceId: string, rows: AuditLogRow[]): Promise<AuditLine[]> {
  const db = getDatabase();
  const group = (row: AuditLogRow) => row.action.split('.')[0]!;
  const uuidTargets = (name: string) => [
    ...new Set(rows.filter((row) => group(row) === name && row.target !== null && UUID.test(row.target)).map((row) => row.target!)),
  ];
  const pageIds = [...new Set(rows.map(pageIdOf).filter((id) => id !== null))];
  const tokenIds = uuidTargets('token');
  const spaceIds = uuidTargets('space');
  const about = rows.filter((row) => ABOUT_PEOPLE.has(group(row)) && row.target !== null);

  const [nameOf, pageRows, tokenRows, spaceRows] = await Promise.all([
    resolveActors(workspaceId, [
      ...rows.map((row) => ({ type: row.actorType, id: row.actorId })),
      ...about.map((row) => ({ type: 'user' as const, id: row.target! })),
    ]),
    pageIds.length === 0
      ? []
      : db
          .select({ id: pages.id, title: pages.title, spaceKey: spaces.key, deletedAt: pages.deletedAt })
          .from(pages)
          .innerJoin(spaces, eq(spaces.id, pages.spaceId))
          .where(and(eq(pages.workspaceId, workspaceId), inArray(pages.id, pageIds))),
    tokenIds.length === 0
      ? []
      : db
          .select({ id: agentTokens.id, name: agentTokens.name })
          .from(agentTokens)
          .where(and(eq(agentTokens.workspaceId, workspaceId), inArray(agentTokens.id, tokenIds))),
    spaceIds.length === 0
      ? []
      : db
          .select({ id: spaces.id, name: spaces.name })
          .from(spaces)
          .where(and(eq(spaces.workspaceId, workspaceId), inArray(spaces.id, spaceIds))),
  ]);
  const pageOf = new Map(pageRows.map((page) => [page.id, page]));
  const named = new Map([...tokenRows, ...spaceRows].map((row) => [row.id, row.name]));

  return rows.map((row) => {
    const pageId = pageIdOf(row);
    const page = pageId === null ? undefined : pageOf.get(pageId);
    const subject =
      text(row, 'title') ??
      (group(row) === 'file' || group(row) === 'folder' ? text(row, 'name') : null) ??
      page?.title ??
      text(row, 'name', 'slug', 'email', 'path') ??
      (row.target !== null ? named.get(row.target) : undefined) ??
      (row.target !== null && ABOUT_PEOPLE.has(group(row)) ? nameOf({ type: 'user', id: row.target }).label : null) ??
      text(row, 'key', 'space') ??
      (row.target !== null && row.target.startsWith('/') ? row.target : null);
    return {
      row,
      actorName: nameOf({ type: row.actorType, id: row.actorId }).label,
      subject,
      page: page && page.deletedAt === null ? { id: page.id, spaceKey: page.spaceKey } : null,
    };
  });
}
