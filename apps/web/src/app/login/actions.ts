'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getLocale } from 'next-intl/server';
import { z } from 'zod';

import { auth } from '@/lib/auth';
import { rememberOrganization } from '@/lib/orgs/cookie';
import { getMembership, getMembershipForUser, getWorkspaceBySlug } from '@/lib/workspace';
import { attemptLogin, auditSignIn } from '@/lib/login';
import { safeNext } from '@/lib/login-return';
import { completeSecondStep } from '@/lib/members/two-factor';
import type { CodeRefusal } from '@/lib/members/two-factor';
import { rememberMailLocale } from '@/lib/mail/digest';
import { OIDC_PROVIDER_ID } from '@/lib/oidc';

export interface LoginFormState {
  error?: 'invalid';
  /** What was typed, so that a mistake in the password does not cost the address. */
  email?: string;
}

const loginSchema = z.object({
  email: z.email().max(320),
  password: z.string().min(1).max(256),
});

export async function signInAction(
  _prevState: LoginFormState,
  formData: FormData,
): Promise<LoginFormState> {
  const typed = formData.get('email');
  const email = typeof typed === 'string' ? typed.slice(0, 320) : '';
  const parsed = loginSchema.safeParse({
    email: typed,
    password: formData.get('password'),
  });

  // A malformed address, a wrong password and an attempt refused by the login
  // rate limit all get the same answer: the form must not let a caller
  // distinguish "no such account" from "wrong password" from "slow down".
  if (!parsed.success) {
    return { error: 'invalid', email };
  }

  const result = await attemptLogin({
    email: parsed.data.email,
    password: parsed.data.password,
    headers: new Headers(await headers()),
  });
  if (result.secondStep) {
    const query = new URLSearchParams();
    for (const name of ['org', 'next']) {
      const value = formData.get(name);
      if (typeof value === 'string' && value !== '') query.set(name, value);
    }
    redirect(query.size === 0 ? '/login/code' : `/login/code?${query}`);
  }
  if (!result.ok || !result.userId) {
    return { error: 'invalid', email };
  }
  return enter(result.userId, formData);
}

/** Where somebody goes once they are in. */
async function enter(userId: string, formData: FormData): Promise<never> {
  await rememberMailLocale(userId, await getLocale());
  // Signed in through an organization's entrance: work in that organization.
  const org = formData.get('org');
  if (typeof org === 'string' && org !== '') {
    const workspace = await getWorkspaceBySlug(org.toLowerCase());
    if (workspace && (await getMembership(userId, workspace.id))) {
      await rememberOrganization(workspace.id);
    }
  }
  // An account still waiting for approval has nothing to open yet.
  if (!(await getMembershipForUser(userId))) redirect('/pending');

  redirect(safeNext(formData.get('next')));
}

export interface CodeFormState {
  error?: CodeRefusal;
}

/** The second step: a code from the app, or one of the backup codes. */
export async function signInCodeAction(_previous: CodeFormState, formData: FormData): Promise<CodeFormState> {
  const code = formData.get('code');
  if (typeof code !== 'string') return { error: 'code' };
  const result = await completeSecondStep({
    code,
    trustDevice: formData.get('trust') === 'on',
    headers: new Headers(await headers()),
  });
  if (!result.ok) return { error: result.reason };
  await auditSignIn(result.userId, 'two_step', new Headers(await headers()));
  return enter(result.userId, formData);
}

/**
 * Starting the single sign-on round trip.
 *
 * The provider is asked for an authorization URL and the browser is sent
 * there; everything after that is the library's callback route, and the person
 * comes back to `/sso`, which decides whether they belong to this workspace.
 *
 * A failure at the provider comes back to the sign-in page with a reason in the
 * address bar rather than an error page, because this is somebody trying to get
 * in and the next thing they need is the password form.
 */
export async function signInWithSsoAction(): Promise<void> {
  let url: string | null = null;
  try {
    const started = await auth.api.signInSocial({
      body: {
        provider: OIDC_PROVIDER_ID,
        callbackURL: '/sso',
        errorCallbackURL: '/login?sso=failed',
        disableRedirect: true,
      },
      headers: new Headers(await headers()),
    });
    url = started?.url ?? null;
  } catch (error) {
    console.error('[sso] the provider could not be reached', error);
  }
  redirect(url ?? '/login?sso=failed');
}
