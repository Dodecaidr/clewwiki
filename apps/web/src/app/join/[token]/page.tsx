import Link from 'next/link';
import { eq, sql } from 'drizzle-orm';
import { users } from '@clewwiki/db';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { Alert } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { SignIn } from '@/components/sign-in';
import { oidcProvider } from '@/lib/auth';
import { passwordSignInAllowed } from '@/lib/password-sign-in';
import { getDatabase } from '@/lib/db';
import { findOpenInvitation } from '@/lib/members/service';
import { getSignedInUser } from '@/lib/session';
import { getWorkspaceById } from '@/lib/workspace';

import { acceptAsMemberAction } from './actions';
import { JoinForm } from './join-form';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('join');
  // The link is a secret: it must not be kept by a search engine or sent on as a referrer.
  return { title: t('title'), robots: { index: false, follow: false }, referrer: 'no-referrer' };
}

async function accountExists(email: string): Promise<boolean> {
  const [row] = await getDatabase()
    .select({ id: users.id })
    .from(users)
    .where(eq(sql`lower(${users.email})`, email))
    .limit(1);
  return row !== undefined;
}

export default async function JoinPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ failed?: string }>;
}) {
  const t = await getTranslations('join');
  const { token } = await params;
  const { failed } = await searchParams;
  const invitation = await findOpenInvitation(decodeURIComponent(token));
  const workspace = invitation ? await getWorkspaceById(invitation.workspaceId) : null;
  const user = invitation ? await getSignedInUser() : null;
  // The invited address already has an account here — the person is in
  // another organization — so they join with it rather than making a second.
  const existing = invitation ? await accountExists(invitation.email) : false;

  return invitation && workspace ? (
        <SignIn title={t('heading', { workspace: workspace.name })} lead={t(`intro_${invitation.role}`)}>
          <div className="grid gap-4 text-sm">
            {failed ? <Alert tone="error">{t('error_invalidInvitation')}</Alert> : null}
            {user && user.email.toLowerCase() === invitation.email ? (
              <form action={acceptAsMemberAction} className="grid gap-3">
                <input type="hidden" name="token" value={token} />
                <p>{t('existingSignedIn', { email: invitation.email })}</p>
                <div>
                  <Button type="submit">{t('joinExisting', { workspace: workspace.name })}</Button>
                </div>
              </form>
            ) : user ? (
              <Alert tone="error">{t('wrongAccount', { signedIn: user.email, invited: invitation.email })}</Alert>
            ) : existing ? (
              <p>
                {t('existingSignIn', { email: invitation.email })}{' '}
                <Link href={`/login?next=${encodeURIComponent(`/join/${token}`)}`} className="tlink">
                  {t('signInToJoin')}
                </Link>
              </p>
            ) : (
              <JoinForm token={token} email={invitation.email} sso={passwordSignInAllowed() ? null : (oidcProvider()?.name ?? null)} />
            )}
          </div>
        </SignIn>
  ) : (
    <SignIn title={t('title')}>
      <Alert tone="error">{t('invalid')}</Alert>
    </SignIn>
  );
}
