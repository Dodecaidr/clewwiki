import 'server-only';

import { and, eq, sql } from 'drizzle-orm';
import { accounts, memberships, users, workspaces } from '@clewwiki/db';
import type { Workspace } from '@clewwiki/db';

import { recordAudit } from '../audit';
import { getDatabase } from '../db';
import { passwordSignInAllowed } from '../password-sign-in';
import { MemberError } from './errors';

/**
 * An organization that asks everybody for a second step.
 *
 * The rule is applied where a session becomes a member of the organization —
 * `getSessionContext` for pages and actions, `authenticateRequest` and
 * `authorizeImportRequest` for REST —
 * and not on the sign-in form: a session opened before the rule was switched on
 * is held to it as well. Until the second step is set up, the organization is
 * closed to them; their other organizations are not.
 *
 * It is about passwords. Somebody who has none signs in through the provider,
 * and the provider decides what it asks for. Agent tokens are not affected.
 */

export function readTwoStepRule(workspace: Pick<Workspace, 'settings'>): boolean {
  return workspace.settings.require_two_step === true;
}

/** What REST answers a session the rule shuts out. */
export const TWO_STEP_REQUIRED = {
  code: 'two_step_required',
  message: 'This organization asks its members for two-step sign-in. Set it up in the browser first.',
} as const;

async function passwordAlone(userId: string): Promise<boolean> {
  const [row] = await getDatabase()
    .select({ enabled: users.twoFactorEnabled })
    .from(users)
    .innerJoin(accounts, and(eq(accounts.userId, users.id), eq(accounts.providerId, 'credential')))
    .where(eq(users.id, userId))
    .limit(1);
  return row !== undefined && row.enabled !== true;
}

/** True when the organization is closed to this person until they set up the second step. */
export async function lacksTwoStep(workspace: Pick<Workspace, 'settings'>, userId: string): Promise<boolean> {
  if (!readTwoStepRule(workspace) || !passwordSignInAllowed()) return false;
  return passwordAlone(userId);
}

async function withoutTwoStep(workspaceId: string): Promise<string[]> {
  const rows = await getDatabase()
    .select({ id: users.id })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .innerJoin(accounts, and(eq(accounts.userId, users.id), eq(accounts.providerId, 'credential')))
    .where(and(eq(memberships.workspaceId, workspaceId), eq(users.twoFactorEnabled, false)));
  return rows.map((row) => row.id);
}

/** Members the rule would stop today. */
export async function countWithoutTwoStep(workspaceId: string): Promise<number> {
  return (await withoutTwoStep(workspaceId)).length;
}

/** Switches the rule. Whoever switches it on must already meet it, so that they do not shut themselves out. */
export async function setTwoStepRule(input: { workspaceId: string; adminId: string; required: boolean }): Promise<void> {
  if (input.required && (await passwordAlone(input.adminId))) throw new MemberError('ownTwoStep');
  await getDatabase().transaction(async (tx) => {
    await tx
      .update(workspaces)
      .set({ settings: sql`${workspaces.settings} || ${JSON.stringify({ require_two_step: input.required })}::jsonb` })
      .where(eq(workspaces.id, input.workspaceId));
    await recordAudit(
      {
        workspaceId: input.workspaceId,
        actorType: 'user',
        actorId: input.adminId,
        action: 'workspace.two_step_rule_changed',
        target: input.workspaceId,
        metadata: { required: input.required },
      },
      tx,
    );
  });
  if (!input.required || !passwordSignInAllowed()) return;
  // Their next request is refused; an editor they have open is a request already under way.
  const { disconnectUser } = await import('../collab/rooms');
  for (const userId of await withoutTwoStep(input.workspaceId)) await disconnectUser(input.workspaceId, userId);
}
