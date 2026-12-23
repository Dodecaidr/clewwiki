import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { Card, CardBody, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { mailConfigured } from '@/lib/mail/settings';

import { ForgotForm } from './forgot-form';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('forgot');
  return { title: t('title') };
}

/** What to do about a forgotten password: a link by mail, or whom to ask when this instance sends none. */
export default async function ForgotPage() {
  const t = await getTranslations('forgot');
  const mail = mailConfigured();
  return (
    <Card className="mx-auto max-w-md">
      <CardHeader>
        <CardTitle as="h1">{t('title')}</CardTitle>
        <CardDescription>{t(mail ? 'intro' : 'introNoMail')}</CardDescription>
      </CardHeader>
      <CardBody className="grid gap-4 text-sm">
        {mail ? (
          <ForgotForm />
        ) : (
          <>
            <p>{t('askAdmin')}</p>
            <p className="text-muted-foreground">{t('askOperator')}</p>
            <pre className="overflow-x-auto rounded-(--radius-base) border border-border bg-muted p-3 font-mono text-xs">
              docker compose exec web clewwiki reset-password {t('emailExample')}
            </pre>
          </>
        )}
        <p>
          <Link href="/login" className="underline underline-offset-2">
            {t('back')}
          </Link>
        </p>
      </CardBody>
    </Card>
  );
}
