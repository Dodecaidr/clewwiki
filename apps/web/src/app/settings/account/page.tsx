import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { Alert, Card, CardBody, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { loginHref } from '@/lib/login-href';
import { getSessionContext } from '@/lib/session';

import { getTwoStepState } from '@/lib/members/two-factor';

import { NameForm, PasswordForm } from './account-forms';
import { TwoStepManage, TwoStepSetup } from './two-step';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('account');
  return { title: t('title') };
}

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ password?: string; twostep?: string }> }) {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }
  const t = await getTranslations('account');
  const tm = await getTranslations('members');
  const twoStep = await getTwoStepState(session.userId);
  const { twostep } = await searchParams;

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{t('title')}</h1>
        <p className="font-mono text-xs text-muted-foreground">
          {session.email} · {tm(`role_${session.role}`)}
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('nameHeading')}</CardTitle>
        </CardHeader>
        <CardBody>
          <NameForm name={session.name} />
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('passwordHeading')}</CardTitle>
          <CardDescription>{t('passwordIntro')}</CardDescription>
        </CardHeader>
        <CardBody className="grid gap-4">
          {(await searchParams).password === 'changed' ? <Alert tone="info">{t('passwordSaved')}</Alert> : null}
          <PasswordForm email={session.email} />
        </CardBody>
      </Card>

      <Card id="two-step">
        <CardHeader>
          <CardTitle>{t('twoStepHeading')}</CardTitle>
          <CardDescription>
            {t(twoStep.enabled ? 'twoStepOn' : twoStep.hasPassword ? 'twoStepIntro' : 'twoStepNoPassword')}
          </CardDescription>
        </CardHeader>
        {twoStep.hasPassword ? (
          <CardBody className="grid gap-4">
            <p className="text-sm">
              <Link href="/guide#two-step" className="underline underline-offset-2">
                {t('twoStepGuide')}
              </Link>
            </p>
            {twostep === 'on' && twoStep.enabled ? <Alert tone="success">{t('twoStepSaved')}</Alert> : null}
            {twostep === 'off' && !twoStep.enabled ? <Alert tone="info">{t('twoStepStopped')}</Alert> : null}
            {twoStep.enabled ? <TwoStepManage email={session.email} /> : <TwoStepSetup email={session.email} />}
          </CardBody>
        ) : null}
      </Card>
    </div>
  );
}
