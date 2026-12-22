import type { MembershipRole, SpaceRole } from '@clewwiki/db';

import { AGENT_SCOPES, DEFAULT_AGENT_SCOPES } from './scopes';
import type { AgentScope } from './scopes';

/**
 * What the three roles mean, in one place.
 *
 * - **viewer** reads. Pages, discussions, comments, history, exports, search,
 *   their own inbox and their own account — and nothing that writes.
 * - **editor** reads and writes content.
 * - **admin** also manages members, agent tokens, spaces and their settings.
 *
 * The same three words describe a person inside one space (`roleInSpace`), where
 * they can only narrow what an editor does or let them run that space.
 *
 * A viewer is to people what a default, read-only token is to agents, and is enforced
 * at the same doors: REST through `requireScopes`, server actions through
 * `getWriterSession`. Being able to *see* a space is a separate question —
 * restricted spaces and their members — and a viewer is asked it like anybody
 * else. Hiding a button is never the control: every write is refused where it
 * is made, and `tests/viewer-role-guard.test.ts` fails when a server action
 * forgets to.
 */

/**
 * The scopes a person's role amounts to over REST. `null` means every scope. A
 * viewer has what a token is issued with by default — who am I, and reading —
 * and the audit log stays with administrators, as it does for everybody.
 */
export function scopesOfRole(role: MembershipRole): readonly string[] | null {
  return role === 'viewer' ? DEFAULT_AGENT_SCOPES : null;
}

export function canWrite(role: MembershipRole): boolean {
  return role !== 'viewer';
}

/**
 * What somebody may do, space by space. Worked out once per request and carried
 * by the session or the API identity, so every door asks the same answer.
 *
 * - `spaceIds` — the spaces they see (`null` for all);
 * - `writableSpaceIds` — the ones they may change (`null` for all);
 * - `managedSpaceIds` — the ones they run without running the workspace.
 */
export interface SpaceRights {
  spaceIds: string[] | null;
  writableSpaceIds: string[] | null;
  managedSpaceIds: string[];
}

/**
 * The role a person has in one space, or `null` when the space does not exist
 * for them. The workspace role is a ceiling in one direction and a floor in the
 * other: a viewer reads whatever a space says, an administrator runs all of them.
 */
export function roleInSpace(
  workspaceRole: MembershipRole,
  space: { restricted: boolean; defaultRole: string; memberRole: string | null },
): SpaceRole | null {
  if (workspaceRole === 'admin') return 'admin';
  if (space.restricted && space.memberRole === null) return null;
  if (workspaceRole === 'viewer') return 'viewer';
  const granted = space.memberRole ?? space.defaultRole;
  // Anything the column should not hold is read as the least it could mean.
  return granted === 'admin' && space.memberRole !== null ? 'admin' : granted === 'editor' ? 'editor' : 'viewer';
}

type RoleHolder = SpaceRights & { role: MembershipRole };

export function canWriteSpace(holder: RoleHolder, spaceId: string): boolean {
  if (!canWrite(holder.role)) return false;
  return holder.writableSpaceIds === null || holder.writableSpaceIds.includes(spaceId);
}

/** Runs this space: its settings, its members, and other people's comments in it. */
export function canManageSpace(holder: RoleHolder, spaceId: string): boolean {
  return holder.role === 'admin' || (canWrite(holder.role) && holder.managedSpaceIds.includes(spaceId));
}

export function mayCreateSpaces(holder: { role: MembershipRole; canCreateSpaces: boolean }): boolean {
  return holder.role === 'admin' || (canWrite(holder.role) && holder.canCreateSpaces);
}

export function mayConnectAgents(holder: { role: MembershipRole; canConnectAgents: boolean }): boolean {
  return holder.role === 'admin' || holder.canConnectAgents;
}

/** The scopes a person can hand to an agent: never more than they hold themselves. */
export function grantableScopes(holder: { role: MembershipRole; canCreateSpaces: boolean }): AgentScope[] {
  if (!canWrite(holder.role)) return [...DEFAULT_AGENT_SCOPES];
  return AGENT_SCOPES.filter(
    (scope) =>
      (scope !== 'audit:read' || holder.role === 'admin') && (scope !== 'spaces:create' || mayCreateSpaces(holder)),
  );
}
