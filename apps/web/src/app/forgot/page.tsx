import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { SignIn } from '@/components/sign-in';
import { passwordSignInAllowed } from '@/lib/password-sign-in';
import { mailConfigured } from '@/lib/mail/settings';

import { ForgotForm } from './forgot-form';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('forgot');
  return { title: t('title') };
}

/** What to do about a forgotten password: a link by mail, or whom to ask when this instance sends none. */
export default async function ForgotPage() {
  if (!passwordSignInAllowed()) redirect('/login');
  const t = await getTranslations('forgot');
  const mail = mailConfigured();
  return (
    <SignIn title={t('title')} lead={t(mail ? 'intro' : 'introNoMail')}>
      <div className="grid gap-4 text-sm">
        {mail ? (
          <ForgotForm />
        ) : (
          <>
            <p>{t('askAdmin')}</p>
            <p className="text-muted-foreground">{t('askOperator')}</p>
            <pre className="overflow-x-auto border border-border bg-muted p-3 font-mono text-sm">
              docker compose exec web clewwiki reset-password {t('emailExample')}
            </pre>
          </>
        )}
        <p>
          <Link href="/login" className="tlink">
            {t('back')}
          </Link>
        </p>
      </div>
    </SignIn>
  );
}
