import 'server-only';

import { and, asc, eq, inArray } from 'drizzle-orm';
import { memberships, spaceMembers, spaces, users } from '@clewwiki/db';
import type { MembershipRole, SpaceRole } from '@clewwiki/db';

import { recordAudit } from '../audit';
import { getDatabase } from '../db';
import type { DbExecutor } from '../db';
import { PageServiceError } from '../pages/errors';
import { getPageById } from '../pages/service';
import type { PageRecord } from '../pages/service';
import { roleInSpace } from '../roles';
import type { SpaceRights } from '../roles';
import { getSpaceById, getSpaceByKey, listSpaces } from './service';
import type { SpaceRecord } from './service';

/**
 * Restricted spaces: who can see what.
 *
 * A space is open to its whole workspace unless it is *restricted*; then it is
 * visible to its members and to workspace administrators, and to everybody
 * else it does not exist — `404`, exactly as a space in another workspace is,
 * so that a refusal never confirms there was something to refuse.
 *
 * **One representation for people and tokens.** An agent token limited to some
 * spaces already carries an allowlist (`spaceIds`), and every REST handler
 * already checks a resource's space against it. A person's visibility is
 * computed into the same shape: `null` when nothing is hidden from them, the
 * list of spaces they can see otherwise. The handlers did not have to learn
 * about people; the identity did.
 *
 * **Reading and writing are one mechanism.** A person can be a reader of one
 * space and a writer of the next. Rather than teach every write path to ask, a
 * caller that is about to write is handed a narrower list: a space they may only
 * read is not in it, and falls out of the same lookup a hidden one does.
 *
 * **Administrators see everything.** They issue tokens, and a token with no
 * space list reaches every space; hiding a space from the people who can mint a
 * key to it would be theatre. It also means a restricted space can never lose
 * its last person who is able to manage it.
 */

/** Anything that can be asked "may you see this space?": an API identity, or a signed-in person. */
export interface Viewer {
  workspaceId: string;
  /** The spaces this viewer can see, or `null` for every space of the workspace. */
  spaceIds: string[] | null;
}

export function canView(viewer: Viewer, spaceId: string): boolean {
  return viewer.spaceIds === null || viewer.spaceIds.includes(spaceId);
}

/**
 * What a person may see, change and run, space by space. `null` in place of a
 * list means "every space", which is the common case; one query either way.
 */
export async function spaceRightsForUser(
  workspaceId: string,
  userId: string,
  role: MembershipRole,
  executor: DbExecutor = getDatabase(),
): Promise<SpaceRights> {
  if (role === 'admin') return { spaceIds: null, writableSpaceIds: null, commentableSpaceIds: null, managedSpaceIds: [] };

  const rows = await executor
    .select({
      id: spaces.id,
      restricted: spaces.restricted,
      defaultRole: spaces.defaultRole,
      memberRole: spaceMembers.role,
    })
    .from(spaces)
    .leftJoin(spaceMembers, and(eq(spaceMembers.spaceId, spaces.id), eq(spaceMembers.userId, userId)))
    .where(eq(spaces.workspaceId, workspaceId));

  const held = rows.map((row) => ({ id: row.id, role: roleInSpace(role, row) }));
  const idsWhere = (wanted: (held: SpaceRole | null) => boolean): string[] =>
    held.filter((space) => wanted(space.role)).map((space) => space.id);
  const visible = idsWhere((space) => space !== null);
  const writable = idsWhere((space) => space === 'admin' || space === 'editor');
  // What an editor in the same place could change. A space that is read-only for
  // everybody is not opened to comments by a role that allows commenting.
  const commentable = rows
    .filter((row) => ['admin', 'editor'].includes(roleInSpace('editor', row) ?? ''))
    .map((row) => row.id);
  return {
    spaceIds: visible.length === held.length ? null : visible,
    // A viewer is given an empty list even in a workspace with no spaces yet.
    writableSpaceIds: role !== 'viewer' && writable.length === held.length ? null : writable,
    commentableSpaceIds: commentable.length === held.length ? null : commentable,
    managedSpaceIds: idsWhere((space) => space === 'admin'),
  };
}

/* ------------------------------------------------------------------ */
/* Lookups for the interface                                           */
/* ------------------------------------------------------------------ */

/**
 * The lookups a page or a server action uses instead of the service's own. They
 * answer `null` for a space the viewer cannot see, and for a page in one, which
 * a caller already treats as "not found" — so a hidden space falls out of every
 * page and every action the same way a missing one does.
 *
 * `tests/space-visibility-guard.test.ts` fails if interface code calls the
 * unguarded lookups directly.
 */
export async function findSpaceByKey(viewer: Viewer, key: string): Promise<SpaceRecord | null> {
  const space = await getSpaceByKey(viewer.workspaceId, key);
  return space && canView(viewer, space.id) ? space : null;
}

export async function findSpaceById(viewer: Viewer, spaceId: string): Promise<SpaceRecord | null> {
  if (!canView(viewer, spaceId)) return null;
  return getSpaceById(viewer.workspaceId, spaceId);
}

export async function findPage(viewer: Viewer, pageId: string): Promise<PageRecord | null> {
  const page = await getPageById(viewer.workspaceId, pageId);
  return page && canView(viewer, page.spaceId) ? page : null;
}

/** The spaces a viewer can see, archived ones left out unless asked for. */
export async function findSpaces(
  viewer: Viewer,
  options: { includeArchived?: boolean } = {},
): Promise<SpaceRecord[]> {
  return listSpaces(viewer.workspaceId, {
    includeArchived: options.includeArchived,
    spaceIds: viewer.spaceIds,
  });
}

/**
 * Ends the live editing sessions of a space after who may see it has changed.
 *
 * Imported on demand: the session module sits above the page service, which
 * this module sits beside, and a static import would tie the two in a knot for
 * the sake of a call that happens when an administrator presses a button.
 */
export async function endLiveSessions(spaceId: string): Promise<void> {
  const { closeRoomsInSpace } = await import('../collab/rooms');
  await closeRoomsInSpace(spaceId);
}

/* ------------------------------------------------------------------ */
/* Members                                                             */
/* ------------------------------------------------------------------ */

export interface SpaceMember {
  userId: string;
  name: string;
  email: string;
  /** Their role in the workspace. Administrators see the space with or without a row. */
  workspaceRole: MembershipRole;
  /** Their role in this space. */
  role: SpaceRole;
  addedAt: Date;
}

/** Everybody in the workspace, for the picker: members of the space first told apart by the caller. */
export async function listWorkspacePeople(
  workspaceId: string,
): Promise<Array<{ userId: string; name: string; email: string; workspaceRole: MembershipRole }>> {
  return getDatabase()
    .select({
      userId: users.id,
      name: users.name,
      email: users.email,
      workspaceRole: memberships.role,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.workspaceId, workspaceId))
    .orderBy(asc(users.name), asc(users.id));
}

export async function listSpaceMembers(workspaceId: string, spaceId: string): Promise<SpaceMember[]> {
  return getDatabase()
    .select({
      userId: users.id,
      name: users.name,
      email: users.email,
      workspaceRole: memberships.role,
      role: spaceMembers.role,
      addedAt: spaceMembers.createdAt,
    })
    .from(spaceMembers)
    .innerJoin(users, eq(users.id, spaceMembers.userId))
    .innerJoin(
      memberships,
      and(eq(memberships.userId, spaceMembers.userId), eq(memberships.workspaceId, workspaceId)),
    )
    .where(and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.workspaceId, workspaceId)))
    .orderBy(asc(users.name), asc(users.id));
}

export interface SetSpaceMembersInput {
  workspaceId: string;
  spaceId: string;
  actor: { type: 'user'; id: string };
  /** The complete list. Given whole, so that the form and the row set cannot disagree. */
  userIds: string[];
  /**
   * What each of them may do. Somebody left out keeps the role they have, and a
   * newcomer without one becomes an editor, which is what being listed has
   * always meant.
   */
  roles?: Readonly<Record<string, SpaceRole>>;
}

/** Most members one space lists. A space for more people than this is an open space. */
export const MAX_SPACE_MEMBERS = 500;

/**
 * Replaces the members of a space. Only people of this workspace can be listed;
 * an id from anywhere else is refused rather than dropped, so a mistake in a
 * request is reported instead of silently hiding the space from somebody.
 */
export async function setSpaceMembers(input: SetSpaceMembersInput): Promise<SpaceMember[]> {
  const wanted = [...new Set(input.userIds)];
  if (wanted.length > MAX_SPACE_MEMBERS) {
    throw new PageServiceError('validation', `A space lists at most ${MAX_SPACE_MEMBERS} members`, {
      max_members: MAX_SPACE_MEMBERS,
    });
  }

  await getDatabase().transaction(async (tx) => {
    const [space] = await tx
      .select({ id: spaces.id, key: spaces.key })
      .from(spaces)
      .where(and(eq(spaces.id, input.spaceId), eq(spaces.workspaceId, input.workspaceId)))
      .limit(1)
      .for('update');
    if (!space) throw new PageServiceError('not_found', 'Space not found');

    if (wanted.length > 0) {
      const known = await tx
        .select({ userId: memberships.userId })
        .from(memberships)
        .where(and(eq(memberships.workspaceId, input.workspaceId), inArray(memberships.userId, wanted)));
      const knownIds = new Set(known.map((row) => row.userId));
      const unknown = wanted.filter((id) => !knownIds.has(id));
      if (unknown.length > 0) {
        throw new PageServiceError('validation', 'Only people of this workspace can be members of a space', {
          unknown_user_ids: unknown,
        });
      }
    }

    const current = await tx
      .select({ userId: spaceMembers.userId, role: spaceMembers.role })
      .from(spaceMembers)
      .where(eq(spaceMembers.spaceId, space.id));
    const currentRoles = new Map(current.map((row) => [row.userId, row.role]));
    const askedFor = new Map(Object.entries(input.roles ?? {}));
    const roleOf = (userId: string): SpaceRole => askedFor.get(userId) ?? currentRoles.get(userId) ?? 'editor';

    const added = wanted.filter((id) => !currentRoles.has(id));
    const removed = [...currentRoles.keys()].filter((id) => !wanted.includes(id));
    const changed = wanted
      .filter((id) => currentRoles.has(id) && currentRoles.get(id) !== roleOf(id))
      .map((id) => ({ user_id: id, from: currentRoles.get(id), to: roleOf(id) }));
    if (added.length === 0 && removed.length === 0 && changed.length === 0) return;

    if (removed.length > 0) {
      await tx
        .delete(spaceMembers)
        .where(and(eq(spaceMembers.spaceId, space.id), inArray(spaceMembers.userId, removed)));
    }
    for (const change of changed) {
      await tx
        .update(spaceMembers)
        .set({ role: change.to })
        .where(and(eq(spaceMembers.spaceId, space.id), eq(spaceMembers.userId, change.user_id)));
    }
    if (added.length > 0) {
      await tx.insert(spaceMembers).values(
        added.map((userId) => ({
          spaceId: space.id,
          userId,
          workspaceId: input.workspaceId,
          role: roleOf(userId),
          addedBy: input.actor.id,
        })),
      );
    }

    await recordAudit(
      {
        workspaceId: input.workspaceId,
        actorType: 'user',
        actorId: input.actor.id,
        action: 'space.members_changed',
        target: space.id,
        metadata: {
          key: space.key,
          added,
          removed,
          changed,
          roles: Object.fromEntries(added.map((id) => [id, roleOf(id)])),
        },
      },
      tx,
    );
  });

  await endLiveSessions(input.spaceId);
  return listSpaceMembers(input.workspaceId, input.spaceId);
}
