'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { createCustomRole, deleteCustomRole, updateCustomRole } from '@/lib/members/custom-roles';
import type { RolePermissions } from '@/lib/members/custom-roles';
import { MemberError } from '@/lib/members/errors';
import type { MemberErrorCode } from '@/lib/members/errors';
import { getSessionContext } from '@/lib/session';

export interface RoleFormState {
  error?: MemberErrorCode;
  /** Changes on every success, so a form can tell one from the next. */
  savedAt?: number;
}

/** Re-checked in every action: the page is a convenience, this is the control. */
async function requireAdmin() {
  const session = await getSessionContext();
  return session && session.role === 'admin' ? session : null;
}

function failure(error: unknown): RoleFormState {
  if (error instanceof MemberError) return { error: error.code };
  console.error('[roles] action failed', error);
  return { error: 'generic' };
}

const permissionsOf = (formData: FormData): RolePermissions => ({
  canComment: formData.get('canComment') === 'on',
  canDelete: formData.get('canDelete') === 'on',
  canCreateSpaces: formData.get('canCreateSpaces') === 'on',
  canConnectAgents: formData.get('canConnectAgents') === 'on',
});

export async function createRoleAction(_previous: RoleFormState, formData: FormData): Promise<RoleFormState> {
  const session = await requireAdmin();
  if (!session) return { error: 'forbidden' };
  const parsed = z
    .object({ name: z.string().max(200), base: z.enum(['editor', 'viewer']) })
    .safeParse({ name: formData.get('name'), base: formData.get('base') });
  if (!parsed.success) return { error: 'roleName' };
  try {
    await createCustomRole({
      workspaceId: session.workspace.id,
      adminId: session.userId,
      ...parsed.data,
      permissions: permissionsOf(formData),
    });
  } catch (error) {
    return failure(error);
  }
  revalidatePath('/settings/members', 'layout');
  return { savedAt: Date.now() };
}

export async function updateRoleAction(_previous: RoleFormState, formData: FormData): Promise<RoleFormState> {
  const session = await requireAdmin();
  if (!session) return { error: 'forbidden' };
  const parsed = z
    .object({ roleId: z.uuid(), name: z.string().max(200) })
    .safeParse({ roleId: formData.get('roleId'), name: formData.get('name') });
  if (!parsed.success) return { error: 'roleName' };
  try {
    await updateCustomRole({
      workspaceId: session.workspace.id,
      adminId: session.userId,
      ...parsed.data,
      permissions: permissionsOf(formData),
    });
  } catch (error) {
    return failure(error);
  }
  revalidatePath('/', 'layout');
  return { savedAt: Date.now() };
}

export async function deleteRoleAction(_previous: RoleFormState, formData: FormData): Promise<RoleFormState> {
  const session = await requireAdmin();
  if (!session) return { error: 'forbidden' };
  const parsed = z
    .object({ roleId: z.uuid(), replacement: z.union([z.enum(['editor', 'viewer']), z.uuid()]).nullable() })
    .safeParse({ roleId: formData.get('roleId'), replacement: formData.get('replacement') || null });
  if (!parsed.success) return { error: 'roleReplacement' };
  try {
    await deleteCustomRole({ workspaceId: session.workspace.id, adminId: session.userId, ...parsed.data });
  } catch (error) {
    return failure(error);
  }
  revalidatePath('/', 'layout');
  return { savedAt: Date.now() };
}
