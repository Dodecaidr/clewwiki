'use server';

import { randomBytes } from 'node:crypto';

import { redirect } from 'next/navigation';
import { getLocale } from 'next-intl/server';

import { rememberMailLocale } from '@/lib/mail/digest';
import { MemberError, acceptInvitation, acceptInvitationAsMember } from '@/lib/members/service';
import { passwordSignInAllowed } from '@/lib/password-sign-in';
import { rememberOrganization } from '@/lib/orgs/cookie';
import { getSignedInUser } from '@/lib/session';

export interface JoinFormState {
  error?: 'invalidInvitation' | 'emailTaken' | 'password' | 'generic';
}

/**
 * Accepts an invitation: the one way, after `/setup`, that an account comes
 * into existence. The authentication library signs the new account in as it
 * creates it, so the person lands in the wiki, not on a second form.
 */
export async function acceptInvitationAction(_previous: JoinFormState, formData: FormData): Promise<JoinFormState> {
  const token = formData.get('token');
  const name = formData.get('name');
  // Where nobody signs in with a password the account gets one nobody knows.
  const password = passwordSignInAllowed() ? formData.get('password') : randomBytes(32).toString('base64url');
  if (typeof token !== 'string' || typeof name !== 'string' || typeof password !== 'string') {
    return { error: 'generic' };
  }

  try {
    const { userId } = await acceptInvitation({ token, name, password });
    await rememberMailLocale(userId, await getLocale());
  } catch (error) {
    if (error instanceof MemberError) {
      const code = error.code;
      return { error: code === 'invalidInvitation' || code === 'emailTaken' || code === 'password' ? code : 'generic' };
    }
    console.error('[join] accepting an invitation failed', error);
    return { error: 'generic' };
  }
  redirect('/');
}

/**
 * The same invitation accepted by an account that already exists — the person
 * is in another organization on this instance and signed in as the address
 * the invitation names. They are switched to the organization they joined.
 */
export async function acceptAsMemberAction(formData: FormData): Promise<void> {
  const token = formData.get('token');
  const user = await getSignedInUser();
  if (typeof token !== 'string' || !user) redirect('/login');
  let workspaceId: string;
  try {
    ({ workspaceId } = await acceptInvitationAsMember({ token, userId: user.id, email: user.email }));
  } catch (error) {
    if (error instanceof MemberError) redirect(`/join/${encodeURIComponent(token)}?failed=1`);
    throw error;
  }
  await rememberOrganization(workspaceId);
  redirect('/');
}
