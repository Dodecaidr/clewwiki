import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { AddShippedButton, ReplaceShippedButton } from './buttons';
import { PageHead } from '@/components/page-head';
import { Alert } from '@/components/ui/card';
import { Section } from '@/components/ui/section';
import { loginHref } from '@/lib/login-href';
import { canWriteSpace } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';
import { isProgram } from '@/lib/skills/inspect';
import { shippedSkillsFor } from '@/lib/skills/shipped';
import { spaceHref, spaceSkillHref, spaceSkillsHref } from '@/lib/spaces/urls';
import { findSpaceByKey } from '@/lib/spaces/visibility';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('skills');
  return { title: t('shippedTitle') };
}

/** The skills that come with clewwiki, what this space already has of them, and one button. */
export default async function ShippedSkillsPage({ params }: { params: Promise<{ key: string }> }) {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }
  const space = await findSpaceByKey(session, (await params).key);
  if (!space) {
    notFound();
  }
  if (!canWriteSpace(session, space.id)) {
    redirect(spaceHref(space.key));
  }

  const t = await getTranslations('skills');
  const ts = await getTranslations('spaces');
  const head = (
    <PageHead
      title={t('shippedTitle')}
      crumbsLabel={ts('breadcrumbLabel')}
      crumbs={[
        { label: space.name, href: spaceHref(space.key) },
        { label: t('title'), href: spaceSkillsHref(space.key) },
        { label: t('shippedTitle') },
      ]}
      lead={t('shippedIntro')}
    />
  );
  if (space.archivedAt !== null) {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        {head}
        <Alert tone="info">{t('archivedNoNewSkills')}</Alert>
      </div>
    );
  }

  const skills = await shippedSkillsFor(session.workspace.id, space.id);
  const count = (state: string): number => skills.filter((skill) => skill.state === state).length;
  const programs = skills.flatMap((skill) => skill.files.filter((file) => isProgram(file.path)).map((file) => `${skill.slug}/${file.path}`));

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      {head}
      <Section title={t('listHeading', { count: skills.length })} titleId="shipped-skills">
        <ul className="rows">
          {skills.map((skill) => (
            <li key={skill.slug} className="row">
              <div className="grid min-w-0 gap-1">
                {skill.state === 'new' ? (
                  <span className="row-title">{skill.slug}</span>
                ) : (
                  <Link href={spaceSkillHref(space.key, skill.slug)} className="row-title cover">
                    {skill.slug}
                  </Link>
                )}
                <p className="text-sm text-muted-foreground">{t.has(`shipped_${skill.slug}`) ? t(`shipped_${skill.slug}`) : skill.description}</p>
              </div>
              <span className="shrink-0 text-sm text-muted-foreground">{t(`shippedState_${skill.state}`)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-6 grid justify-items-start gap-4">
          {programs.length > 0 ? <p className="text-sm">{t('shippedProgram', { path: programs.join(', ') })}</p> : null}
          {count('new') > 0 ? <AddShippedButton spaceKey={space.key} count={count('new')} /> : null}
          {count('different') > 0 ? (
            <>
              <p className="text-sm">{t('shippedDifferent', { count: count('different') })}</p>
              <ReplaceShippedButton spaceKey={space.key} />
            </>
          ) : null}
          {count('same') === skills.length ? <p>{t('shippedAll')}</p> : null}
        </div>
      </Section>
    </div>
  );
}
