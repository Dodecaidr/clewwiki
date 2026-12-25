'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getLocale } from 'next-intl/server';

import { rememberMailLocale, setDigestEnabled } from '@/lib/mail/digest';
import { changeOwnName, changeOwnPassword } from '@/lib/members/account';
import { sendAddressConfirmation } from '@/lib/members/confirm-address';
import { confirmTwoStep, renewBackupCodes, startTwoStep, stopTwoStep } from '@/lib/members/two-factor';
import type { TwoStepSetup } from '@/lib/members/two-factor';
import { MemberError } from '@/lib/members/service';
import { qrPath } from '@/lib/qr';
import type { MemberErrorCode } from '@/lib/members/service';
import { getAccountSession } from '@/lib/session';

export interface AccountFormState {
  error?: MemberErrorCode;
  saved?: boolean;
}

function failure(error: unknown): AccountFormState {
  if (error instanceof MemberError) return { error: error.code };
  console.error('[account] action failed', error);
  return { error: 'generic' };
}

/** Both actions act on the session's own account and take no id: there is nobody else they could reach. */
export async function changeNameAction(_previous: AccountFormState, formData: FormData): Promise<AccountFormState> {
  const session = await getAccountSession();
  if (!session) return { error: 'forbidden' };
  const name = formData.get('name');
  if (typeof name !== 'string') return { error: 'name' };

  try {
    await changeOwnName({ workspaceId: session.workspace.id, userId: session.userId, headers: await headers() }, name);
    revalidatePath('/', 'layout');
    return { saved: true };
  } catch (error) {
    return failure(error);
  }
}

export async function changePasswordAction(_previous: AccountFormState, formData: FormData): Promise<AccountFormState> {
  const session = await getAccountSession();
  if (!session) return { error: 'forbidden' };
  const currentPassword = formData.get('currentPassword');
  const newPassword = formData.get('newPassword');
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') return { error: 'password' };

  try {
    await changeOwnPassword(
      { workspaceId: session.workspace.id, userId: session.userId, headers: await headers() },
      { currentPassword, newPassword },
    );
  } catch (error) {
    return failure(error);
  }
  // Changing the password replaces this session too, and its new cookie is only
  // on the *response*: a page re-rendered inside this request would still be
  // read with the old one and look signed out. A redirect is a new request.
  redirect('/settings/account?password=changed');
}

export async function setMailAction(_previous: AccountFormState, formData: FormData): Promise<AccountFormState> {
  const session = await getAccountSession();
  if (!session) return { error: 'forbidden' };
  try {
    await setDigestEnabled(session.userId, formData.get('enabled') === 'on');
    await rememberMailLocale(session.userId, await getLocale());
    revalidatePath('/settings/account');
    return { saved: true };
  } catch (error) {
    return failure(error);
  }
}

export interface ConfirmAddressState {
  status?: 'sent' | 'off' | 'confirmed' | 'limited' | 'failed';
}

/** Sends the link to the session's own address: there is no other it could be sent to. */
export async function sendConfirmationAction(): Promise<ConfirmAddressState> {
  const session = await getAccountSession();
  if (!session) return { status: 'failed' };
  try {
    await rememberMailLocale(session.userId, await getLocale());
    const status = await sendAddressConfirmation({ userId: session.userId });
    if (status === 'confirmed') revalidatePath('/settings/account');
    return { status };
  } catch (error) {
    console.error('[mail] a confirmation link could not be sent', error);
    return { status: 'failed' };
  }
}

export interface TwoStepFormState extends AccountFormState {
  /** Shown while setting it up, and never again. */
  setup?: TwoStepSetup & { qr: { path: string; size: number } };
  backupCodes?: string[];
}

export async function startTwoStepAction(_previous: TwoStepFormState, formData: FormData): Promise<TwoStepFormState> {
  const session = await getAccountSession();
  if (!session) return { error: 'forbidden' };
  const password = formData.get('password');
  if (typeof password !== 'string') return { error: 'currentPassword' };
  try {
    const setup = await startTwoStep(
      { workspaceId: session.workspace.id, userId: session.userId, headers: await headers() },
      password,
    );
    return { setup: { ...setup, qr: qrPath(setup.uri) } };
  } catch (error) {
    return failure(error);
  }
}

export async function confirmTwoStepAction(_previous: TwoStepFormState, formData: FormData): Promise<TwoStepFormState> {
  const session = await getAccountSession();
  if (!session) return { error: 'forbidden' };
  const code = formData.get('code');
  if (typeof code !== 'string') return { error: 'code' };
  try {
    await confirmTwoStep({ workspaceId: session.workspace.id, userId: session.userId, headers: await headers() }, code);
  } catch (error) {
    return failure(error);
  }
  // The session was replaced; a redirect reads it with the new cookie, as above.
  redirect('/settings/account?twostep=on');
}

export async function stopTwoStepAction(_previous: TwoStepFormState, formData: FormData): Promise<TwoStepFormState> {
  const session = await getAccountSession();
  if (!session) return { error: 'forbidden' };
  const password = formData.get('password');
  if (typeof password !== 'string') return { error: 'currentPassword' };
  try {
    await stopTwoStep({ workspaceId: session.workspace.id, userId: session.userId, headers: await headers() }, password);
  } catch (error) {
    return failure(error);
  }
  redirect('/settings/account?twostep=off');
}

export async function renewCodesAction(_previous: TwoStepFormState, formData: FormData): Promise<TwoStepFormState> {
  const session = await getAccountSession();
  if (!session) return { error: 'forbidden' };
  const password = formData.get('password');
  if (typeof password !== 'string') return { error: 'currentPassword' };
  try {
    return {
      backupCodes: await renewBackupCodes(
        { workspaceId: session.workspace.id, userId: session.userId, headers: await headers() },
        password,
      ),
    };
  } catch (error) {
    return failure(error);
  }
}
