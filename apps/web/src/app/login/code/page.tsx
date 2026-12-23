import { headers } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { Card, CardBody, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { pendingSecondStep } from '@/lib/members/two-factor';

import { CodeForm } from './code-form';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('loginCode');
  return { title: t('title') };
}

/** The second step of signing in. Without a password just accepted there is nothing to finish here. */
export default async function LoginCodePage({ searchParams }: { searchParams: Promise<{ org?: string; next?: string }> }) {
  if (!(await pendingSecondStep(await headers()))) redirect('/login');
  const query = await searchParams;
  const t = await getTranslations('loginCode');

  return (
    <Card className="mx-auto max-w-md">
      <CardHeader>
        <CardTitle as="h1">{t('title')}</CardTitle>
        <CardDescription>{t('intro')}</CardDescription>
      </CardHeader>
      <CardBody className="grid gap-4 text-sm">
        <CodeForm org={query.org} next={query.next} />
        <details className="rounded-(--radius-base) border border-border p-3">
          <summary className="cursor-pointer font-medium">{t('help')}</summary>
          <ul className="mt-3 grid list-disc gap-2 pl-5 text-muted-foreground">
            <li>{t('helpTime')}</li>
            <li>{t('helpEntry')}</li>
            <li>{t('helpBackup')}</li>
            <li>{t('lost')}</li>
          </ul>
        </details>
        <p>
          <Link href="/login" className="underline underline-offset-2">
            {t('back')}
          </Link>
        </p>
      </CardBody>
    </Card>
  );
}
