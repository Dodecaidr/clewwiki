'use server';

import { redirect } from 'next/navigation';

import { confirmAddress } from '@/lib/members/confirm-address';
import { getSessionContext } from '@/lib/session';

/** Confirms the address of the signed-in account, and of no other: the link is checked against it. */
export async function confirmAddressAction(formData: FormData): Promise<void> {
  const session = await getSessionContext();
  const token = String(formData.get('token') ?? '').slice(0, 200);
  if (!session) redirect('/login');
  const done = await confirmAddress({ workspaceId: session.workspace.id, userId: session.userId, token });
  redirect(done ? '/settings/account#mail' : `/confirm/${encodeURIComponent(token)}`);
}
