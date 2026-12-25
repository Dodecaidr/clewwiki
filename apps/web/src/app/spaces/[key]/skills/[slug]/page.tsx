import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { SkillFindings } from '../skill-findings';
import { DeleteSkillButton } from './delete-skill-button';
import { PageHead } from '@/components/page-head';
import { CopyBlock } from '@/components/copy-block';
import { PageBody } from '@/components/page-body';
import { buttonVariants } from '@/components/ui/button';
import { Section } from '@/components/ui/section';
import { Who } from '@/components/who';
import { loginHref } from '@/lib/login-href';
import { getAuthBaseUrl } from '@/lib/env';
import { lowerHeadings, renderMarkdown } from '@/lib/pages/markdown';
import { renderLabels } from '@/lib/pages/render-labels';
import { resolveActors } from '@/lib/reviews/service';
import { canManageSpace, canWriteSpace, mayDelete } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';
import { buildSkillsInstallCommand, skillInstallPath } from '@/lib/skills/install';
import { inspectSkill } from '@/lib/skills/inspect';
import { textOf } from '@/lib/skills/package';
import { skillMarkdown } from '@/lib/skills/serialize';
import { getSkillBySlug, listSkillRevisions, readSkillFiles } from '@/lib/skills/service';
import { newSpaceSkillHref, spaceHref, spaceSkillEditHref, spaceSkillRevisionHref, spaceSkillsHref } from '@/lib/spaces/urls';
import { findSpaceByKey } from '@/lib/spaces/visibility';
import { getWhen } from '@/lib/when';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ key: string; slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const session = await getSessionContext();
  if (!session) return { title: 'clewwiki' };
  const { key, slug } = await params;
  const space = await findSpaceByKey(session, key);
  if (!space) return { title: 'clewwiki' };
  const skill = await getSkillBySlug(session.workspace.id, space.id, slug);
  return { title: skill?.name ?? 'clewwiki' };
}

/**
 * One skill: what it is, the instructions in it, and the two ways to take it
 * away with you — the assembled `SKILL.md` to paste, or the command that writes
 * it where an agent host will find it.
 */
export default async function SkillPage({ params }: Props) {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }
  const { key, slug } = await params;
  const space = await findSpaceByKey(session, key);
  if (!space) {
    notFound();
  }
  const skill = await getSkillBySlug(session.workspace.id, space.id, slug);
  if (!skill) {
    notFound();
  }

  const canWrite = canWriteSpace(session, space.id) && space.archivedAt === null;
  const t = await getTranslations('skills');
  const tp = await getTranslations('pages');
  const when = await getWhen();

  const html = lowerHeadings(await renderMarkdown(skill.body, await renderLabels()));
  const markdown = skillMarkdown(skill);
  const files = (await readSkillFiles(skill.id)).map((file) => ({
    path: file.path,
    size: file.data.length,
    text: textOf(file.data),
  }));
  const findings = inspectSkill([
    { path: 'SKILL.md', text: markdown },
    ...files.flatMap((file) => (file.text === null ? [] : [{ path: file.path, text: file.text }])),
  ]);
  const revisions = await listSkillRevisions(skill.id);
  const nameOf = await resolveActors(
    session.workspace.id,
    revisions.map((revision) => ({ type: revision.authorType, id: revision.authorId })),
  );
  const command = buildSkillsInstallCommand({
    baseUrl: getAuthBaseUrl(),
    spaceKey: space.key,
    slug: skill.slug,
  });

  return (
    <article>
      <PageHead
        title={skill.name}
        crumbsLabel={t('title')}
        crumbs={[
          { label: space.name, href: spaceHref(space.key) },
          { label: t('title'), href: spaceSkillsHref(space.key) },
          { label: skill.name },
        ]}
        actions={
          <>
            {canWrite ? (
              <Link href={spaceSkillEditHref(space.key, skill.slug)} className={buttonVariants({ size: 'sm' })}>
                {tp('edit')}
              </Link>
            ) : null}
            <a href="#install" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              {t('toInstall')}
            </a>
          </>
        }
        lead={skill.description}
      >
        <p className="mt-4 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span className="font-mono">
            {skill.slug}
            {skill.version ? ` ${skill.version}` : ''}
          </span>
          {skill.tags.map((tag) => (
            <Link key={tag} href={`${spaceSkillsHref(space.key)}?tag=${encodeURIComponent(tag)}`} className="tlink font-mono hover:text-foreground">
              {tag}
            </Link>
          ))}
          <span>
            {t('updatedLabel')}: {when(skill.updatedAt)}
          </span>
        </p>
      </PageHead>

      {findings.length > 0 ? (
        <Section title={t('findingsHeadingCount', { count: findings.length })} titleId="skill-findings" note={<p>{t('findingsIntro')}</p>}>
          <SkillFindings findings={findings} />
        </Section>
      ) : null}

      <Section title={t('body')} titleId="skill-body">
        {skill.body.trim() === '' ? <p className="text-muted-foreground">{t('emptyBody')}</p> : <PageBody html={html} />}
      </Section>

      {files.length > 0 ? (
        <Section title={t('filesHeading')} titleId="skill-files" note={<p>{t('filesCount', { count: files.length })}</p>}>
          <ul className="rows">
            {files.map((file) => (
              <li key={file.path} className="row">
                {file.text === null ? (
                  <span className="font-mono text-sm text-muted-foreground [overflow-wrap:anywhere]">{file.path}</span>
                ) : (
                  <details className="min-w-0">
                    <summary className="cursor-pointer font-mono text-sm [overflow-wrap:anywhere]">{file.path}</summary>
                    <pre className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap border border-border p-3 font-mono text-sm [overflow-wrap:anywhere]">
                      {file.text}
                    </pre>
                  </details>
                )}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section
        id="install"
        className="scroll-mt-20"
        title={t('installOneHeading')}
        titleId="skill-install"
        note={<p>{t('installOneIntro', { path: skillInstallPath(skill.slug) })}</p>}
      >
        <div className="grid gap-4">
          <CopyBlock code={command} wrap />
          <details>
            <summary className="tlink cursor-pointer text-sm">{t('showSkillMd')}</summary>
            <div className="mt-3">
              <CopyBlock code={markdown} label={t('copySkillMd')} wrap />
            </div>
          </details>
          <div className="flex flex-wrap gap-2">
            <a href={`/api/v1/spaces/${space.key}/skills/${skill.slug}/package`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              {t('download')}
            </a>
            {canWrite ? (
              <Link
                href={`${newSpaceSkillHref(space.key)}/upload?slug=${skill.slug}`}
                className={buttonVariants({ variant: 'outline', size: 'sm' })}
              >
                {t('uploadVersion')}
              </Link>
            ) : null}
          </div>
        </div>
      </Section>

      <Section title={t('revisionsHeading')} titleId="skill-revisions" note={<p>{t('revisionsIntro')}</p>}>
        <ol className="rows">
          {revisions.map((revision) => (
            <li key={revision.number} className="row">
              <div className="grid min-w-0 gap-1">
                <Link href={spaceSkillRevisionHref(space.key, skill.slug, revision.number)} className="row-title cover">
                  {t('revisionTitle', { number: revision.number })}
                </Link>
                {revision.restoredFrom === null ? null : (
                  <span className="text-sm text-muted-foreground">{t('revisionRestored', { number: revision.restoredFrom })}</span>
                )}
              </div>
              <Who
                type={revision.authorType}
                id={revision.authorId}
                name={nameOf({ type: revision.authorType, id: revision.authorId }).label}
                className="shrink-0"
              >
                {when(revision.createdAt)}
              </Who>
            </li>
          ))}
        </ol>
      </Section>

      {canManageSpace(session, space.id) && mayDelete(session) ? (
        <Section title={t('deleteHeading')} titleId="skill-delete" note={<p>{t('deleteIntro')}</p>}>
          <DeleteSkillButton spaceKey={space.key} slug={skill.slug} />
        </Section>
      ) : null}
    </article>
  );
}
