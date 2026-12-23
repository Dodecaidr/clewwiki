import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { SkillFindings } from '../skill-findings';
import { DeleteSkillButton } from './delete-skill-button';
import { CopyBlock } from '@/components/copy-block';
import { PageBody } from '@/components/page-body';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardBody, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { loginHref } from '@/lib/login-href';
import { getAuthBaseUrl } from '@/lib/env';
import { renderMarkdown } from '@/lib/pages/markdown';
import { renderLabels } from '@/lib/pages/render-labels';
import { resolveActors } from '@/lib/reviews/service';
import { canManageSpace, canWriteSpace, mayDelete } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';
import { buildSkillsInstallCommand, skillInstallPath } from '@/lib/skills/install';
import { inspectSkill } from '@/lib/skills/inspect';
import { textOf } from '@/lib/skills/package';
import { skillMarkdown } from '@/lib/skills/serialize';
import { getSkillBySlug, listSkillRevisions, readSkillFiles } from '@/lib/skills/service';
import { newSpaceSkillHref, spaceSkillEditHref, spaceSkillRevisionHref, spaceSkillsHref } from '@/lib/spaces/urls';
import { formatDateTime } from '@/lib/utils';
import { findSpaceByKey } from '@/lib/spaces/visibility';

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
  const format = await getFormatter();

  const html = await renderMarkdown(skill.body, await renderLabels());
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
  const tr = await getTranslations('reviews');
  const command = buildSkillsInstallCommand({
    baseUrl: getAuthBaseUrl(),
    spaceKey: space.key,
    slug: skill.slug,
  });

  return (
    <article className="grid gap-5">
      <header className="grid gap-3 border-b border-border pb-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="grid gap-1">
            <h1 className="text-2xl font-semibold tracking-tight">{skill.name}</h1>
            <p className="font-mono text-xs text-muted-foreground">
              {skill.slug}
              {skill.version ? ` · ${skill.version}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href={spaceSkillsHref(space.key)}
              className={buttonVariants({ variant: 'ghost', size: 'sm' })}
            >
              {t('backToList')}
            </Link>
            <a href="#install" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
              {t('toInstall')}
            </a>
            {canWrite ? (
              <Link
                href={spaceSkillEditHref(space.key, skill.slug)}
                className={buttonVariants({ variant: 'outline', size: 'sm' })}
              >
                {tp('edit')}
              </Link>
            ) : null}
          </div>
        </div>
        <p className="max-w-2xl text-sm text-muted-foreground">{skill.description}</p>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {skill.tags.map((tag) => (
            <Link
              key={tag}
              href={`${spaceSkillsHref(space.key)}?tag=${encodeURIComponent(tag)}`}
              className="rounded-(--radius-base) border border-border px-2 py-0.5 font-mono hover:bg-secondary"
            >
              {tag}
            </Link>
          ))}
          <span>
            {t('updatedLabel')}: {formatDateTime(format, skill.updatedAt)}
          </span>
        </div>
      </header>

      {findings.length > 0 ? (
        <Card className="border-warning">
          <CardHeader>
            <CardTitle>{t('findingsHeadingCount', { count: findings.length })}</CardTitle>
            <CardDescription>{t('findingsIntro')}</CardDescription>
          </CardHeader>
          <CardBody>
            <SkillFindings findings={findings} />
          </CardBody>
        </Card>
      ) : null}

      {skill.body.trim() === '' ? (
        <p className="text-sm text-muted-foreground">{t('emptyBody')}</p>
      ) : (
        <PageBody html={html} />
      )}

      {files.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('filesHeading')}</CardTitle>
            <CardDescription>{t('filesCount', { count: files.length })}</CardDescription>
          </CardHeader>
          <CardBody className="grid gap-2">
            {files.map((file) =>
              file.text === null ? (
                <span key={file.path} className="break-all px-3 font-mono text-xs text-muted-foreground">
                  {file.path}
                </span>
              ) : (
                <details key={file.path} className="rounded-(--radius-base) border border-border px-3 py-2">
                  <summary className="cursor-pointer break-all font-mono text-xs">{file.path}</summary>
                  <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words font-mono text-xs">{file.text}</pre>
                </details>
              ),
            )}
          </CardBody>
        </Card>
      ) : null}

      <Card id="install" className="scroll-mt-4">
        <CardHeader>
          <CardTitle>{t('installOneHeading')}</CardTitle>
          <CardDescription>
            {t('installOneIntro', { path: skillInstallPath(skill.slug) })}
          </CardDescription>
        </CardHeader>
        <CardBody className="grid gap-4">
          <CopyBlock code={command} wrap />
          <details>
            <summary className="cursor-pointer text-sm font-medium">{t('showSkillMd')}</summary>
            <div className="mt-2">
              <CopyBlock code={markdown} label={t('copySkillMd')} wrap />
            </div>
          </details>
          <div className="flex flex-wrap gap-2">
            <a
              href={`/api/v1/spaces/${space.key}/skills/${skill.slug}/package`}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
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
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('revisionsHeading')}</CardTitle>
          <CardDescription>{t('revisionsIntro')}</CardDescription>
        </CardHeader>
        <CardBody>
          <ol className="grid gap-1 text-sm">
            {revisions.map((revision) => {
              const author = nameOf({ type: revision.authorType, id: revision.authorId });
              return (
                <li key={revision.number} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 max-lg:py-2">
                  <Link href={spaceSkillRevisionHref(space.key, skill.slug, revision.number)} className="underline underline-offset-2">
                    {t('revisionTitle', { number: revision.number })}
                  </Link>
                  <span className="text-muted-foreground">
                    {author.type === 'agent' ? tr('byAgent', { name: author.label }) : author.label} ·{' '}
                    {formatDateTime(format, revision.createdAt)}
                    {revision.restoredFrom === null ? null : ` · ${t('revisionRestored', { number: revision.restoredFrom })}`}
                  </span>
                </li>
              );
            })}
          </ol>
        </CardBody>
      </Card>

      {canManageSpace(session, space.id) && mayDelete(session) ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('deleteHeading')}</CardTitle>
            <CardDescription>{t('deleteIntro')}</CardDescription>
          </CardHeader>
          <CardBody>
            <DeleteSkillButton
              spaceKey={space.key}
              slug={skill.slug}
              label={t('delete')}
              confirm={t('deleteConfirm')}
            />
          </CardBody>
        </Card>
      ) : null}
    </article>
  );
}
