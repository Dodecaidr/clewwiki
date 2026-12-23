import 'server-only';

import { and, asc, count, eq, inArray, isNull, sql } from 'drizzle-orm';
import { customRoles, invitations, memberships } from '@clewwiki/db';
import type { MembershipRole } from '@clewwiki/db';

import { recordAudit } from '../audit';
import { getDatabase } from '../db';
import type { DbExecutor } from '../db';
import { MemberError } from './errors';

/**
 * Roles an organization names for itself.
 *
 * A role is one of the two that are not administrators with single permissions
 * moved, and only the ones that mean something there: a viewer can be let into
 * comments and discussions, an editor can be kept from deleting. Neither can be
 * turned into an administrator, so naming a role never hands anybody the
 * organization.
 *
 * What a role allows is copied into the memberships that hold it. Every check
 * in the product reads the membership, and none of them has to know that named
 * roles exist. The copying is done here and nowhere else, under a lock on the
 * organization's memberships, so a role changed while somebody is being given
 * it cannot leave them with what it used to say.
 */

export const MAX_CUSTOM_ROLES = 10;
export const MAX_ROLE_NAME = 40;

export interface RolePermissions {
  canComment: boolean;
  canDelete: boolean;
  canCreateSpaces: boolean;
  canConnectAgents: boolean;
}

export interface CustomRole extends RolePermissions {
  id: string;
  name: string;
  base: 'editor' | 'viewer';
}

export interface CustomRoleListing extends CustomRole {
  members: number;
}

/** What a membership row holds for a role: the built-in one it amounts to, and the permissions. */
export interface HeldRole extends RolePermissions {
  role: MembershipRole;
  customRoleId: string | null;
}

/** Names that already mean something else on the same screen, in every language it is shown in. */
const TAKEN = new Set([
  'admin', 'administrator', 'editor', 'writer', 'viewer', 'reader',
  'админ', 'администратор', 'редактор', 'писатель', 'читатель', 'наблюдатель',
]);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const columns = {
  id: customRoles.id,
  name: customRoles.name,
  base: customRoles.base,
  canComment: customRoles.canComment,
  canDelete: customRoles.canDelete,
  canCreateSpaces: customRoles.canCreateSpaces,
  canConnectAgents: customRoles.canConnectAgents,
};

export async function listCustomRoles(workspaceId: string): Promise<CustomRoleListing[]> {
  return getDatabase()
    .select({ ...columns, members: count(memberships.id) })
    .from(customRoles)
    .leftJoin(memberships, eq(memberships.customRoleId, customRoles.id))
    .where(eq(customRoles.workspaceId, workspaceId))
    .groupBy(customRoles.id)
    .orderBy(asc(sql`lower(${customRoles.name})`));
}

/** A permission that means nothing for the base is stored as the base has it. */
function permissionsOn(base: 'editor' | 'viewer', wanted: RolePermissions): RolePermissions {
  return base === 'editor'
    ? { ...wanted, canComment: true }
    : { canComment: wanted.canComment, canDelete: false, canCreateSpaces: false, canConnectAgents: wanted.canConnectAgents };
}

/**
 * What a choice in a role list stands for: a built-in role, or the id of one of
 * this organization's own. The row is held until the caller's transaction ends.
 */
export async function resolveRole(tx: DbExecutor, workspaceId: string, choice: string): Promise<HeldRole> {
  if (choice === 'admin' || choice === 'editor' || choice === 'viewer') {
    return {
      role: choice,
      customRoleId: null,
      canComment: false,
      canDelete: true,
      canCreateSpaces: false,
      canConnectAgents: false,
    };
  }
  const [role] = UUID.test(choice)
    ? await tx
        .select(columns)
        .from(customRoles)
        .where(and(eq(customRoles.id, choice), eq(customRoles.workspaceId, workspaceId)))
        .for('share')
        .limit(1)
    : [];
  if (!role) throw new MemberError('roleGone');
  const { canComment, canDelete, canCreateSpaces, canConnectAgents } = role;
  return { role: role.base, customRoleId: role.id, canComment, canDelete, canCreateSpaces, canConnectAgents };
}

function normalizeName(raw: string): string {
  const name = raw.replace(/\s+/g, ' ').trim();
  if (name === '' || name.length > MAX_ROLE_NAME) throw new MemberError('roleName');
  if (TAKEN.has(name.toLowerCase())) throw new MemberError('roleTaken');
  return name;
}

/** Every change here starts with the same lock `changeMemberRole` takes, so the two take turns. */
async function lockMemberships(tx: DbExecutor, workspaceId: string): Promise<void> {
  await tx.select({ id: memberships.id }).from(memberships).where(eq(memberships.workspaceId, workspaceId)).for('update');
}

async function assertNameFree(tx: DbExecutor, workspaceId: string, name: string, exceptId?: string): Promise<void> {
  const same = await tx
    .select({ id: customRoles.id })
    .from(customRoles)
    .where(and(eq(customRoles.workspaceId, workspaceId), eq(sql`lower(${customRoles.name})`, sql`lower(${name})`)));
  if (same.some((row) => row.id !== exceptId)) throw new MemberError('roleTaken');
}

const auditOf = (role: Omit<CustomRole, 'id'>) => ({
  name: role.name,
  base: role.base,
  comment: role.canComment,
  delete: role.canDelete,
  create_spaces: role.canCreateSpaces,
  connect_agents: role.canConnectAgents,
});

export async function createCustomRole(input: {
  workspaceId: string;
  adminId: string;
  name: string;
  base: 'editor' | 'viewer';
  permissions: RolePermissions;
}): Promise<CustomRole> {
  const name = normalizeName(input.name);
  return getDatabase().transaction(async (tx) => {
    await lockMemberships(tx, input.workspaceId);
    const [held] = await tx.select({ total: count() }).from(customRoles).where(eq(customRoles.workspaceId, input.workspaceId));
    if ((held?.total ?? 0) >= MAX_CUSTOM_ROLES) throw new MemberError('roleLimit');
    await assertNameFree(tx, input.workspaceId, name);
    const [created] = await tx
      .insert(customRoles)
      .values({ workspaceId: input.workspaceId, name, base: input.base, ...permissionsOn(input.base, input.permissions) })
      .returning(columns);
    if (!created) throw new MemberError('generic');
    await recordAudit(
      {
        workspaceId: input.workspaceId,
        actorType: 'user',
        actorId: input.adminId,
        action: 'role.created',
        target: created.id,
        metadata: auditOf(created),
      },
      tx,
    );
    return created;
  });
}

/** Renames a role or moves its permissions, for everybody who holds it. What it is based on stays. */
export async function updateCustomRole(input: {
  workspaceId: string;
  adminId: string;
  roleId: string;
  name: string;
  permissions: RolePermissions;
}): Promise<CustomRole> {
  const name = normalizeName(input.name);
  return getDatabase().transaction(async (tx) => {
    await lockMemberships(tx, input.workspaceId);
    const [current] = await tx
      .select(columns)
      .from(customRoles)
      .where(and(eq(customRoles.id, input.roleId), eq(customRoles.workspaceId, input.workspaceId)))
      .for('update')
      .limit(1);
    if (!current) throw new MemberError('roleGone');
    await assertNameFree(tx, input.workspaceId, name, current.id);

    const permissions = permissionsOn(current.base, input.permissions);
    const next = { ...current, name, ...permissions };
    if (JSON.stringify(auditOf(next)) === JSON.stringify(auditOf(current))) return current;
    await tx.update(customRoles).set({ name, ...permissions }).where(eq(customRoles.id, current.id));
    const holders = await tx
      .update(memberships)
      .set(permissions)
      .where(and(eq(memberships.workspaceId, input.workspaceId), eq(memberships.customRoleId, current.id)))
      .returning({ id: memberships.id });
    await recordAudit(
      {
        workspaceId: input.workspaceId,
        actorType: 'user',
        actorId: input.adminId,
        action: 'role.updated',
        target: current.id,
        metadata: { from: auditOf(current), to: auditOf(next), members: holders.length },
      },
      tx,
    );
    return next;
  });
}

/**
 * Deletes a role after giving whoever holds it, and whoever is invited to it,
 * another one. The replacement is the administrator's to pick when anybody is
 * affected: every default would either take something away or hand something out.
 */
export async function deleteCustomRole(input: {
  workspaceId: string;
  adminId: string;
  roleId: string;
  replacement: string | null;
}): Promise<void> {
  const moved = await getDatabase().transaction(async (tx) => {
    await lockMemberships(tx, input.workspaceId);
    const [current] = await tx
      .select(columns)
      .from(customRoles)
      .where(and(eq(customRoles.id, input.roleId), eq(customRoles.workspaceId, input.workspaceId)))
      .for('update')
      .limit(1);
    if (!current) throw new MemberError('roleGone');

    const holders = await tx
      .select({ userId: memberships.userId })
      .from(memberships)
      .where(eq(memberships.customRoleId, current.id));
    const invited = await tx
      .select({ id: invitations.id })
      .from(invitations)
      .where(and(eq(invitations.customRoleId, current.id), isNull(invitations.acceptedAt), isNull(invitations.revokedAt)));
    if (holders.length > 0 || invited.length > 0) {
      // Not the role going away, and not the organization: that is given to one person at a time.
      if (input.replacement === null || input.replacement === current.id || input.replacement === 'admin') {
        throw new MemberError('roleReplacement');
      }
      const next = await resolveRole(tx, input.workspaceId, input.replacement);
      if (holders.length > 0) {
        await tx.update(memberships).set(next).where(eq(memberships.customRoleId, current.id));
      }
      if (invited.length > 0) {
        await tx
          .update(invitations)
          .set({ role: next.role, customRoleId: next.customRoleId })
          .where(inArray(invitations.id, invited.map((row) => row.id)));
      }
    }
    await tx.delete(customRoles).where(eq(customRoles.id, current.id));
    await recordAudit(
      {
        workspaceId: input.workspaceId,
        actorType: 'user',
        actorId: input.adminId,
        action: 'role.deleted',
        target: current.id,
        metadata: { ...auditOf(current), members: holders.length, invitations: invited.length, replacement: input.replacement },
      },
      tx,
    );
    return holders.map((row) => row.userId);
  });
  // An open editor belongs to the role they had.
  const { disconnectUser } = await import('../collab/rooms');
  for (const userId of moved) await disconnectUser(input.workspaceId, userId);
}
