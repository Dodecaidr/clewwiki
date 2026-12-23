import 'server-only';

import { and, desc, eq, gt, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { agentTokens, memberships, pages, spaces, users } from '@clewwiki/db';
import type { Workspace } from '@clewwiki/db';

import { getDatabase } from './db';
import { listActivity } from './people/service';
import type { Activity } from './people/service';

/**
 * What the front page tells somebody who has just signed in. Like the inbox it
 * is read from where the work itself lives, and only from the spaces they see.
 */

/** Read further back than is shown: one page is usually several changes in a row. */
const ACTIVITY_ROWS = 80;

/** The pages this person, or an agent of theirs, wrote or commented on last. Each page once. */
export async function listRecentWork(input: {
  workspace: Pick<Workspace, 'id' | 'settings'>;
  userId: string;
  spaceIds: readonly string[];
  limit: number;
}): Promise<Activity[]> {
  const agents = await getDatabase()
    .select({ id: agentTokens.id })
    .from(agentTokens)
    .where(and(eq(agentTokens.workspaceId, input.workspace.id), eq(agentTokens.ownerId, input.userId)));
  const activity = await listActivity({
    workspace: input.workspace,
    actors: [{ type: 'user', id: input.userId }, ...agents.map((agent) => ({ type: 'agent' as const, id: agent.id }))],
    spaceIds: input.spaceIds,
    limit: ACTIVITY_ROWS,
  });
  const latest = new Map<string, Activity>();
  for (const item of activity) {
    // A file's activity carries the file's name, not the page's.
    if (item.pageId === null || item.kind === 'file' || latest.has(item.pageId)) continue;
    latest.set(item.pageId, item);
  }
  return [...latest.values()].slice(0, input.limit);
}

export interface ChangedPage {
  id: string;
  title: string;
  updatedAt: Date;
  by: { type: 'user' | 'agent'; id: string };
  space: { key: string; name: string };
}

export async function listChangedPages(
  workspaceId: string,
  spaceIds: readonly string[],
  limit: number,
): Promise<ChangedPage[]> {
  if (spaceIds.length === 0) return [];
  const rows = await getDatabase()
    .select({
      id: pages.id,
      title: pages.title,
      updatedAt: pages.updatedAt,
      byType: pages.updatedByType,
      byId: pages.updatedById,
      key: spaces.key,
      name: spaces.name,
    })
    .from(pages)
    .innerJoin(spaces, eq(spaces.id, pages.spaceId))
    .where(
      and(
        eq(pages.workspaceId, workspaceId),
        inArray(pages.spaceId, [...spaceIds]),
        isNull(pages.deletedAt),
        isNull(pages.archivedAt),
      ),
    )
    .orderBy(desc(pages.updatedAt), pages.id)
    .limit(limit);
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    updatedAt: row.updatedAt,
    by: { type: row.byType, id: row.byId },
    space: { key: row.key, name: row.name },
  }));
}

export interface FirstSteps {
  space: boolean;
  page: boolean;
  people: boolean;
  agent: boolean;
}

/** How far a new organization has got: what the administrator's first card ticks off. */
export async function getFirstSteps(workspaceId: string, userId: string): Promise<FirstSteps> {
  const db = getDatabase();
  const one = { found: sql<number>`1` };
  const [space, page, people, agent] = await Promise.all([
    db.select(one).from(spaces).where(eq(spaces.workspaceId, workspaceId)).limit(1),
    db
      .select(one)
      .from(pages)
      .where(and(eq(pages.workspaceId, workspaceId), isNull(pages.deletedAt)))
      .limit(1),
    db
      .select(one)
      .from(memberships)
      .where(and(eq(memberships.workspaceId, workspaceId), ne(memberships.userId, userId)))
      .limit(1),
    db
      .select(one)
      .from(agentTokens)
      .where(
        and(
          eq(agentTokens.workspaceId, workspaceId),
          isNull(agentTokens.revokedAt),
          or(isNull(agentTokens.expiresAt), gt(agentTokens.expiresAt, new Date())),
        ),
      )
      .limit(1),
  ]);
  return { space: space.length > 0, page: page.length > 0, people: people.length > 0, agent: agent.length > 0 };
}

/** Who to ask, by name, for somebody who has no space to open. */
export async function listAdministratorNames(workspaceId: string, limit = 3): Promise<string[]> {
  const rows = await getDatabase()
    .select({ name: users.name })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.role, 'admin')))
    .orderBy(memberships.createdAt)
    .limit(limit);
  return rows.map((row) => row.name);
}
