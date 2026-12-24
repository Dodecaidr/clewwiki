import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { SkillForm } from '../skill-form';
import { PageHead } from '@/components/page-head';
import { Alert } from '@/components/ui/card';
import { loginHref } from '@/lib/login-href';
import { canWriteSpace } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';
import { spaceHref, spaceSkillsHref } from '@/lib/spaces/urls';
import { findSpaceByKey } from '@/lib/spaces/visibility';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('skills');
  return { title: t('createTitle') };
}

/** Writing a new skill: the fields of its front matter, then its instructions. */
export default async function NewSkillPage({ params }: { params: Promise<{ key: string }> }) {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }
  const space = await findSpaceByKey(session, (await params).key);
  if (!space) {
    notFound();
  }

  // A viewer has no business on a screen that writes. The action behind it
  // would refuse them anyway; this saves them filling in a form to find out.
  if (!canWriteSpace(session, space.id)) {
    redirect(spaceHref(space.key));
  }

  const t = await getTranslations('skills');
  const ts = await getTranslations('spaces');

  if (space.archivedAt !== null) {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <PageHead title={t('createTitle')} crumbsLabel={ts('breadcrumbLabel')} crumbs={[{ label: space.name, href: spaceHref(space.key) }, { label: t('title'), href: spaceSkillsHref(space.key) }, { label: t('createTitle') }]} />
        <Alert tone="info">{t('archivedNoNewSkills')}</Alert>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHead title={t('createTitle')} crumbsLabel={ts('breadcrumbLabel')} crumbs={[{ label: space.name, href: spaceHref(space.key) }, { label: t('title'), href: spaceSkillsHref(space.key) }, { label: t('createTitle') }]} lead={t('createIntro')} />
      <SkillForm
        mode="create"
        spaceKey={space.key}
        initial={{ slug: '', name: '', description: '', version: '', tags: '', body: '' }}
        cancelHref={spaceSkillsHref(space.key)}
      />
    </div>
  );
}
