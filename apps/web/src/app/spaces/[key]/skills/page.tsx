import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { CopyBlock } from '@/components/copy-block';
import { buttonVariants } from '@/components/ui/button';
import { PageHead } from '@/components/page-head';
import { Section } from '@/components/ui/section';
import { loginHref } from '@/lib/login-href';
import { canWriteSpace } from '@/lib/roles';
import { getAuthBaseUrl } from '@/lib/env';
import { getSessionContext } from '@/lib/session';
import { buildSkillsInstallCommand } from '@/lib/skills/install';
import { inspectSkillFile } from '@/lib/skills/inspect';
import { skillMarkdown } from '@/lib/skills/serialize';
import { listSkills, listSkillsWithPrograms, listSkillTags } from '@/lib/skills/service';
import { newSpaceSkillHref, shippedSkillsHref, spaceHref, spaceSkillHref, spaceSkillsHref } from '@/lib/spaces/urls';
import { getWhen } from '@/lib/when';
import { findSpaceByKey } from '@/lib/spaces/visibility';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ key: string }>; searchParams: Promise<{ tag?: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('skills');
  return { title: t('title') };
}

/**
 * A space's skills registry: the instruction packages this project publishes
 * for the agents that work on it, and the one command that puts them on a
 * machine.
 */
export default async function SpaceSkillsPage({ params, searchParams }: Props) {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }
  const space = await findSpaceByKey(session, (await params).key);
  if (!space) {
    notFound();
  }

  const t = await getTranslations('skills');
  const when = await getWhen();

  const tag = (await searchParams).tag?.trim().toLowerCase() || undefined;
  const [entries, tags] = await Promise.all([
    listSkills(session.workspace.id, space.id, { tag }),
    listSkillTags(session.workspace.id, space.id),
  ]);

  // Of the instructions themselves and of programs beside them. What the check
  // says about the other files is on the skill's own page.
  const programs = await listSkillsWithPrograms(entries.map((skill) => skill.id));
  const toRead = new Set(
    entries
      .filter((skill) => programs.has(skill.id) || inspectSkillFile('SKILL.md', skillMarkdown(skill)).length > 0)
      .map((skill) => skill.slug),
  );

  const installCommand = buildSkillsInstallCommand({
    baseUrl: getAuthBaseUrl(),
    spaceKey: space.key,
  });

  const mayWrite = space.archivedAt === null && canWriteSpace(session, space.id);

  return (
    <div>
      <PageHead
        title={t('title')}
        crumbsLabel={t('title')}
        crumbs={[{ label: space.name, href: spaceHref(space.key) }, { label: t('title') }]}
        actions={
          mayWrite ? (
            <>
              <Link href={newSpaceSkillHref(space.key)} className={buttonVariants({ size: 'sm' })}>
                {t('new')}
              </Link>
              <Link href={`${newSpaceSkillHref(space.key)}/upload`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                {t('upload')}
              </Link>
              <Link href={shippedSkillsHref(space.key)} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                {t('shipped')}
              </Link>
            </>
          ) : null
        }
        lead={t('intro')}
      />

      <Section title={t('listHeading', { count: entries.length })} titleId="skills-list">
        {tags.length > 0 ? (
          <nav aria-label={t('tagsLabel')} className="seg mb-3">
            <Link href={spaceSkillsHref(space.key)} aria-current={tag ? undefined : 'true'}>
              {t('tagAll')}
            </Link>
            {tags.map((entry) => (
              <Link key={entry} href={`${spaceSkillsHref(space.key)}?tag=${encodeURIComponent(entry)}`} aria-current={tag === entry ? 'true' : undefined}>
                {entry}
              </Link>
            ))}
          </nav>
        ) : null}
        {entries.length === 0 ? (
          <div className="grid justify-items-start gap-4">
            <p className="text-muted-foreground">{tag ? t('emptyForTag', { tag }) : t('empty')}</p>
            <Link href="/guide#rules-and-skills" className="tlink text-sm">
              {t('whatIsThis')}
            </Link>
          </div>
        ) : (
          <ul className="rows">
            {entries.map((skill) => (
              <li key={skill.slug} className="row">
                <div className="grid min-w-0 gap-1">
                  <Link href={spaceSkillHref(space.key, skill.slug)} className="row-title cover">
                    {skill.name}
                  </Link>
                  {/* Written for an agent to decide by, so often long; whole on the skill's own page. */}
                  <p className="line-clamp-2 text-sm text-muted-foreground">{skill.description}</p>
                  {toRead.has(skill.slug) ? <p className="text-sm font-semibold">{t('readFirst')}</p> : null}
                </div>
                <span className="shrink-0 text-sm text-muted-foreground">
                  {skill.version ? `${skill.version}, ` : ''}
                  {when(skill.updatedAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {entries.length > 0 ? (
        <Section title={t('installHeading')} titleId="skills-install" note={<p>{t('installIntro')}</p>}>
          <div className="grid gap-4">
            {toRead.size > 0 ? <p className="font-semibold">{t('readBeforeAll', { count: toRead.size })}</p> : null}
            <CopyBlock code={installCommand} wrap />
          </div>
        </Section>
      ) : null}
    </div>
  );
}
