'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { issueAgentToken, revokeAgentToken, takeOverAgentToken } from '@/lib/agent-tokens';
import { recordAudit } from '@/lib/audit';
import { grantableScopes, mayConnectAgents } from '@/lib/roles';
import { AGENT_SCOPES, MAX_MEMBER_TOKEN_DAYS, normalizeScopes } from '@/lib/scopes';
import { getSessionContext } from '@/lib/session';
import { findSpaces } from '@/lib/spaces/visibility';

export interface TokenFormState {
  error?: 'forbidden' | 'name' | 'scopes' | 'spaces' | 'expiry' | 'createNeedsAll' | 'generic';
  /** Present exactly once, right after a token is issued. */
  issuedToken?: string;
  issuedName?: string;
  revoked?: boolean;
}

const createSchema = z.object({
  name: z.string().trim().min(1).max(100),
  expiresInDays: z.coerce.number().int().min(0).max(3650),
  scopes: z.array(z.enum(AGENT_SCOPES)).min(1),
  spaceAccess: z.enum(['all', 'selected']),
  spaceIds: z.array(z.uuid()),
});

export async function createAgentTokenAction(
  _prevState: TokenFormState,
  formData: FormData,
): Promise<TokenFormState> {
  const session = await getSessionContext();
  // Authorization is re-checked here, in the action. The page-level check is a
  // UI affordance; this one is the control.
  if (!session || !mayConnectAgents(session)) {
    return { error: 'forbidden' };
  }

  const parsed = createSchema.safeParse({
    name: formData.get('name'),
    // A missing field means the default lifetime, not "never": a token without
    // an expiry has to be asked for explicitly.
    expiresInDays: formData.get('expiresInDays') ?? '30',
    scopes: normalizeScopes(formData.getAll('scopes').map(String)),
    // A form without the field — an older page, a script — means every
    // space, which is what a token meant before spaces existed.
    spaceAccess: formData.get('spaceAccess') === 'selected' ? 'selected' : 'all',
    spaceIds: formData.getAll('spaceIds').map(String),
  });

  if (!parsed.success) {
    const fieldErrors = z.flattenError(parsed.error).fieldErrors;
    if (fieldErrors.scopes) return { error: 'scopes' };
    if (fieldErrors.name) return { error: 'name' };
    if (fieldErrors.spaceIds) return { error: 'spaces' };
    return { error: 'generic' };
  }

  // Nobody hands an agent more than they hold. The token is held to this again on
  // every request; refusing here says so while there is somebody to read it.
  const grantable = grantableScopes(session);
  if (parsed.data.scopes.some((scope) => !grantable.includes(scope))) return { error: 'scopes' };
  if (
    session.role !== 'admin' &&
    (parsed.data.expiresInDays === 0 || parsed.data.expiresInDays > MAX_MEMBER_TOKEN_DAYS)
  ) {
    return { error: 'expiry' };
  }
  if (parsed.data.spaceAccess === 'selected' && parsed.data.scopes.includes('spaces:create')) {
    return { error: 'createNeedsAll' };
  }

  // A restriction names spaces of this workspace, and at least one: an empty
  // list would issue a token that can reach nothing, which is never what the
  // person filling in the form meant.
  let spaceIds: string[] | null = null;
  let spaceKeys: string[] | null = null;
  if (parsed.data.spaceAccess === 'selected') {
    const known = await findSpaces(session, { includeArchived: true });
    const chosen = known.filter((space) => parsed.data.spaceIds.includes(space.id));
    if (chosen.length === 0 || chosen.length !== new Set(parsed.data.spaceIds).size) {
      return { error: 'spaces' };
    }
    spaceIds = chosen.map((space) => space.id);
    spaceKeys = chosen.map((space) => space.key);
  }

  try {
    const issued = await issueAgentToken({
      workspaceId: session.workspace.id,
      name: parsed.data.name,
      scopes: parsed.data.scopes,
      expiresInDays: parsed.data.expiresInDays > 0 ? parsed.data.expiresInDays : null,
      spaceIds,
      createdBy: session.userId,
    });

    await recordAudit({
      workspaceId: session.workspace.id,
      actorType: 'user',
      actorId: session.userId,
      action: 'token.issued',
      target: issued.record.id,
      metadata: {
        name: issued.record.name,
        scopes: issued.record.scopes,
        spaces: spaceKeys,
        expiresAt: issued.record.expiresAt?.toISOString() ?? null,
      },
    });

    revalidatePath('/tokens');
    return { issuedToken: issued.token, issuedName: issued.record.name };
  } catch {
    return { error: 'generic' };
  }
}

const revokeSchema = z.object({ tokenId: z.uuid() });

export async function revokeAgentTokenAction(
  _prevState: TokenFormState,
  formData: FormData,
): Promise<TokenFormState> {
  const session = await getSessionContext();
  if (!session || !mayConnectAgents(session)) {
    return { error: 'forbidden' };
  }

  const parsed = revokeSchema.safeParse({ tokenId: formData.get('tokenId') });
  if (!parsed.success) {
    return { error: 'generic' };
  }

  // The workspace and, for anybody but an administrator, the owner are part of
  // the update predicate: guessing an id revokes nothing that is not theirs.
  const revoked = await revokeAgentToken(
    session.workspace.id,
    parsed.data.tokenId,
    session.role === 'admin' ? {} : { ownerId: session.userId },
  );
  if (!revoked) {
    return { error: 'generic' };
  }

  await recordAudit({
    workspaceId: session.workspace.id,
    actorType: 'user',
    actorId: session.userId,
    action: 'token.revoked',
    target: parsed.data.tokenId,
  });

  revalidatePath('/tokens');
  return { revoked: true };
}

/**
 * Makes the administrator the owner of somebody else's token, or of one that
 * has none: for an agent the team relies on whose person has left.
 */
export async function takeOverAgentTokenAction(
  _prevState: TokenFormState,
  formData: FormData,
): Promise<TokenFormState> {
  const session = await getSessionContext();
  if (!session || session.role !== 'admin') return { error: 'forbidden' };

  const parsed = revokeSchema.safeParse({ tokenId: formData.get('tokenId') });
  if (!parsed.success) return { error: 'generic' };

  const taken = await takeOverAgentToken(session.workspace.id, parsed.data.tokenId, session.userId);
  if (!taken) return { error: 'generic' };

  await recordAudit({
    workspaceId: session.workspace.id,
    actorType: 'user',
    actorId: session.userId,
    action: 'token.taken_over',
    target: parsed.data.tokenId,
    metadata: { name: taken.name, previousOwner: taken.previousOwnerId, limitedToOpenSpaces: taken.limited },
  });

  revalidatePath('/tokens');
  return {};
}
