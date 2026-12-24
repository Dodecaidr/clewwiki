import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { CreateSpaceForm } from './create-space-form';
import { PageHead } from '@/components/page-head';
import { Alert } from '@/components/ui/card';
import { Section } from '@/components/ui/section';
import { loginHref } from '@/lib/login-href';
import { mayCreateSpaces } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('spaces');
  return { title: t('createTitle') };
}

export default async function NewSpacePage() {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }
  const t = await getTranslations('spaces');

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHead title={t('createTitle')} lead={t('createIntro')} />
      {!mayCreateSpaces(session) ? (
        <Alert tone="info">{t('createNotAllowed')}</Alert>
      ) : (
        <Section title={t('createHeading')}>
          <CreateSpaceForm />
        </Section>
      )}
    </div>
  );
}
