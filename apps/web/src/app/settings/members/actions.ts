'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { getAuthBaseUrl } from '@/lib/env';
import { createPasswordReset } from '@/lib/members/account';
import { removeTwoStep } from '@/lib/members/two-factor';
import { MemberError, changeMemberRole, createInvitation, removeMember, revokeInvitation } from '@/lib/members/service';
import type { MemberErrorCode } from '@/lib/members/service';
import { setTwoStepRule } from '@/lib/members/two-step-rule';
import { getSessionContext } from '@/lib/session';

export interface MembersFormState {
  error?: MemberErrorCode;
  /** Present exactly once, right after an invitation is made. */
  inviteLink?: string;
  invitedEmail?: string;
  /** Present exactly once, right after a reset link is made. */
  resetLink?: string;
}

/** A built-in role, or the id of one the organization named; the service says whether it exists. */
const roleChoice = z.union([z.enum(['admin', 'editor', 'viewer']), z.uuid()]);
const inviteSchema = z.object({ email: z.string().trim().min(3).max(254), role: roleChoice });
const roleSchema = z.object({ userId: z.string().min(1).max(200), role: roleChoice });

/**
 * Authorisation is re-checked in every action. The page hides these forms from
 * anybody who is not an administrator; that is an affordance, and this is the
 * control.
 */
async function requireAdmin() {
  const session = await getSessionContext();
  return session && session.role === 'admin' ? session : null;
}

function failure(error: unknown): MembersFormState {
  if (error instanceof MemberError) return { error: error.code };
  console.error('[members] action failed', error);
  return { error: 'generic' };
}

export async function inviteMemberAction(_previous: MembersFormState, formData: FormData): Promise<MembersFormState> {
  const session = await requireAdmin();
  if (!session) return { error: 'forbidden' };

  const parsed = inviteSchema.safeParse({ email: formData.get('email'), role: formData.get('role') });
  if (!parsed.success) return { error: 'email' };

  try {
    const { invitation, token } = await createInvitation({
      workspaceId: session.workspace.id,
      admin: { id: session.userId },
      email: parsed.data.email,
      role: parsed.data.role,
    });
    revalidatePath('/settings/members');
    return { inviteLink: `${getAuthBaseUrl().replace(/\/+$/, '')}/join/${token}`, invitedEmail: invitation.email };
  } catch (error) {
    return failure(error);
  }
}

export async function revokeInvitationAction(_previous: MembersFormState, formData: FormData): Promise<MembersFormState> {
  const session = await requireAdmin();
  if (!session) return { error: 'forbidden' };

  const invitationId = z.uuid().safeParse(formData.get('invitationId'));
  if (!invitationId.success) return { error: 'notFound' };
  try {
    await revokeInvitation({
      workspaceId: session.workspace.id,
      admin: { id: session.userId },
      invitationId: invitationId.data,
    });
    revalidatePath('/settings/members');
    return {};
  } catch (error) {
    return failure(error);
  }
}

export async function changeRoleAction(_previous: MembersFormState, formData: FormData): Promise<MembersFormState> {
  const session = await requireAdmin();
  if (!session) return { error: 'forbidden' };

  const parsed = roleSchema.safeParse({ userId: formData.get('userId'), role: formData.get('role') });
  if (!parsed.success) return { error: 'notFound' };
  try {
    await changeMemberRole({
      workspaceId: session.workspace.id,
      admin: { id: session.userId },
      ...parsed.data,
      // An administrator may do both already, and a named role says so itself:
      // for either the form has nothing to send.
      permissions:
        parsed.data.role === 'editor' || parsed.data.role === 'viewer'
          ? {
              canCreateSpaces: formData.get('canCreateSpaces') === 'on',
              canConnectAgents: formData.get('canConnectAgents') === 'on',
            }
          : undefined,
    });
    revalidatePath('/', 'layout');
    return {};
  } catch (error) {
    return failure(error);
  }
}

export async function removeMemberAction(_previous: MembersFormState, formData: FormData): Promise<MembersFormState> {
  const session = await requireAdmin();
  if (!session) return { error: 'forbidden' };

  const userId = z.string().min(1).max(200).safeParse(formData.get('userId'));
  if (!userId.success) return { error: 'notFound' };
  try {
    await removeMember({ workspaceId: session.workspace.id, admin: { id: session.userId }, userId: userId.data });
    revalidatePath('/', 'layout');
    return {};
  } catch (error) {
    return failure(error);
  }
}

export async function createResetLinkAction(_previous: MembersFormState, formData: FormData): Promise<MembersFormState> {
  const session = await requireAdmin();
  if (!session) return { error: 'forbidden' };

  const userId = z.string().min(1).max(200).safeParse(formData.get('userId'));
  if (!userId.success) return { error: 'notFound' };
  try {
    const { token } = await createPasswordReset({
      workspaceId: session.workspace.id,
      admin: { id: session.userId },
      userId: userId.data,
    });
    return { resetLink: `${getAuthBaseUrl().replace(/\/+$/, '')}/reset/${token}` };
  } catch (error) {
    return failure(error);
  }
}

/** Whether everybody who signs in with a password must have a second step. */
export async function setTwoStepRuleAction(_previous: MembersFormState, formData: FormData): Promise<MembersFormState> {
  const session = await requireAdmin();
  if (!session) return { error: 'forbidden' };
  const required = z.enum(['on', 'off']).safeParse(formData.get('required'));
  if (!required.success) return { error: 'generic' };
  try {
    await setTwoStepRule({ workspaceId: session.workspace.id, adminId: session.userId, required: required.data === 'on' });
    revalidatePath('/settings/members');
    return {};
  } catch (error) {
    return failure(error);
  }
}

/** For somebody who lost the phone and the backup codes. */
export async function removeTwoStepAction(_previous: MembersFormState, formData: FormData): Promise<MembersFormState> {
  const session = await requireAdmin();
  if (!session) return { error: 'forbidden' };

  const userId = z.string().min(1).max(200).safeParse(formData.get('userId'));
  if (!userId.success) return { error: 'notFound' };
  try {
    await removeTwoStep({ workspaceId: session.workspace.id, admin: { id: session.userId }, userId: userId.data });
    revalidatePath('/settings/members');
    return {};
  } catch (error) {
    return failure(error);
  }
}
