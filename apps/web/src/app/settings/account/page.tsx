import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { PageHead } from '@/components/page-head';
import { Alert } from '@/components/ui/card';
import { Outcome } from '@/components/ui/outcome';
import { Section } from '@/components/ui/section';
import { passwordSignInAllowed } from '@/lib/password-sign-in';
import { loginHref } from '@/lib/login-href';
import { digestEnabled } from '@/lib/mail/digest';
import { readDigestHour } from '@/lib/mail/digest-hour';
import { mailConfigured } from '@/lib/mail/settings';
import { getSessionContext } from '@/lib/session';

import { isEmailVerified } from '@/lib/members/verified';
import { getTwoStepState } from '@/lib/members/two-factor';

import { MailForm, NameForm, PasswordForm } from './account-forms';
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
  const mail = mailConfigured() && readDigestHour() !== null;
  const { twostep } = await searchParams;

  return (
    <div>
      <PageHead title={t('title')}>
        <p className="mt-4 text-muted-foreground [overflow-wrap:anywhere]">
          {session.email}, {tm(`role_${session.role}`)}
        </p>
      </PageHead>

      <Section title={t('nameHeading')}>
        <NameForm name={session.name} />
      </Section>

      {passwordSignInAllowed() ? (
        <>
          <Section title={t('passwordHeading')} note={<p>{t('passwordIntro')}</p>}>
            <div className="grid gap-4">
              {(await searchParams).password === 'changed' ? <Alert tone="info">{t('passwordSaved')}</Alert> : null}
              <PasswordForm email={session.email} />
            </div>
          </Section>

          <Section
            id="two-step"
            title={t('twoStepHeading')}
            note={
              <>
                <p>{t(twoStep.enabled ? 'twoStepOn' : twoStep.hasPassword ? 'twoStepIntro' : 'twoStepNoPassword')}</p>
                {twoStep.hasPassword ? (
                  <Link href="/guide#two-step" className="tlink">
                    {t('twoStepGuide')}
                  </Link>
                ) : null}
              </>
            }
          >
            {twoStep.hasPassword ? (
              <div className="grid gap-4">
                {twostep === 'on' && twoStep.enabled ? (
                  <Outcome at="on" param="twostep">
                    <Alert tone="success">{t('twoStepSaved')}</Alert>
                  </Outcome>
                ) : null}
                {twostep === 'off' && !twoStep.enabled ? (
                  <Outcome at="off" param="twostep">
                    <Alert tone="info">{t('twoStepStopped')}</Alert>
                  </Outcome>
                ) : null}
                {twoStep.enabled ? <TwoStepManage email={session.email} /> : <TwoStepSetup email={session.email} />}
              </div>
            ) : null}
          </Section>
        </>
      ) : null}

      {mail ? (
        <Section id="mail" title={t('mailHeading')} note={<p>{t('mailIntro')}</p>}>
          {(await isEmailVerified(session.userId)) ? (
            <MailForm enabled={await digestEnabled(session.userId)} email={session.email} />
          ) : (
            <p className="[overflow-wrap:anywhere]">{t('mailUnverified', { email: session.email })}</p>
          )}
        </Section>
      ) : null}
    </div>
  );
}
