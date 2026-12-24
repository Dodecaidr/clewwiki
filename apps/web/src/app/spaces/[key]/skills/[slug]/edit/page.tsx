import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { SkillForm } from '../../skill-form';
import { PageHead } from '@/components/page-head';
import { loginHref } from '@/lib/login-href';
import { canWriteSpace } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';
import { getSkillBySlug } from '@/lib/skills/service';
import { spaceHref, spaceSkillHref, spaceSkillsHref } from '@/lib/spaces/urls';
import { findSpaceByKey } from '@/lib/spaces/visibility';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ key: string; slug: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('skills');
  return { title: t('editTitle') };
}

/** Editing a skill. The same form as creating one, with the fields filled in. */
export default async function EditSkillPage({ params }: Props) {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }
  const { key, slug } = await params;
  const space = await findSpaceByKey(session, key);
  if (!space) {
    notFound();
  }

  // A viewer has no business on a screen that writes. The action behind it
  // would refuse them anyway; this saves them filling in a form to find out.
  if (!canWriteSpace(session, space.id)) {
    redirect(spaceHref(space.key));
  }
  const skill = await getSkillBySlug(session.workspace.id, space.id, slug);
  if (!skill) {
    notFound();
  }

  const t = await getTranslations('skills');
  const ts = await getTranslations('spaces');

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHead title={t('editTitle')} crumbsLabel={ts('breadcrumbLabel')} crumbs={[{ label: space.name, href: spaceHref(space.key) }, { label: t('title'), href: spaceSkillsHref(space.key) }, { label: skill.name, href: spaceSkillHref(space.key, skill.slug) }, { label: t('editTitle') }]} />
      <SkillForm
        mode="edit"
        spaceKey={space.key}
        initial={{
          slug: skill.slug,
          name: skill.name,
          description: skill.description,
          version: skill.version ?? '',
          tags: skill.tags.join(', '),
          body: skill.body,
        }}
        cancelHref={spaceSkillHref(space.key, skill.slug)}
      />
    </div>
  );
}
