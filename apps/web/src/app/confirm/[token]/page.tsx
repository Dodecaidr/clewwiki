import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { SignIn } from '@/components/sign-in';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/card';
import { loginHref } from '@/lib/login-href';
import { checkConfirmation } from '@/lib/members/confirm-address';
import { getSessionContext } from '@/lib/session';

import { confirmAddressAction } from './actions';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('confirmAddress');
  return { title: t('title'), robots: { index: false, follow: false }, referrer: 'no-referrer' };
}

/**
 * Where the link from the mail leads. Opening it confirms nothing by itself:
 * mail programs open links too, and the button is pressed by a person.
 */
export default async function ConfirmAddressPage({ params }: { params: Promise<{ token: string }> }) {
  const session = await getSessionContext();
  if (!session) redirect(await loginHref());
  const t = await getTranslations('confirmAddress');
  const { token } = await params;
  const state = await checkConfirmation(session.userId, token);
  if (state === 'confirmed') redirect('/settings/account#mail');

  return state === 'good' ? (
    <SignIn title={t('title')} lead={t('intro', { email: session.email })}>
      <form action={confirmAddressAction}>
        <input type="hidden" name="token" value={token} />
        <Button type="submit">{t('submit')}</Button>
      </form>
    </SignIn>
  ) : (
    <SignIn title={t('title')}>
      <Alert tone="error">{t('invalid', { email: session.email })}</Alert>
      <Link href="/settings/account#mail" className="tlink text-sm">
        {t('toSettings')}
      </Link>
    </SignIn>
  );
}
