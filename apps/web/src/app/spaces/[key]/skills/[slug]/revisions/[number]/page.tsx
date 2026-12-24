import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { diffText, splitLines } from '@clewwiki/content/diff';
import type { Metadata } from 'next';

import { PageHead } from '@/components/page-head';
import { DiffView } from '@/components/diff-view';
import { Alert } from '@/components/ui/card';
import { loginHref } from '@/lib/login-href';
import { resolveActors } from '@/lib/reviews/service';
import { canWriteSpace } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';
import { skillMarkdown } from '@/lib/skills/serialize';
import { getSkillBySlug, getSkillRevision, listSkillRevisions } from '@/lib/skills/service';
import { spaceHref, spaceSkillHref, spaceSkillsHref } from '@/lib/spaces/urls';
import { findSpaceByKey } from '@/lib/spaces/visibility';
import { formatDateTime } from '@/lib/utils';

import { RestoreSkillButton } from './restore-button';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ key: string; slug: string; number: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations('skills');
  return { title: t('revisionTitle', { number: (await params).number }) };
}

/** One saved state of a skill: what it changed, and the way back to it. */
export default async function SkillRevisionPage({ params }: Props) {
  const session = await getSessionContext();
  if (!session) redirect(await loginHref());
  const { key, slug, number: raw } = await params;
  if (!/^[1-9]\d{0,8}$/.test(raw)) notFound();
  const number = Number(raw);
  const space = await findSpaceByKey(session, key);
  const skill = space ? await getSkillBySlug(session.workspace.id, space.id, slug) : null;
  if (!space || !skill) notFound();
  const [revision, previous, [latest]] = await Promise.all([
    getSkillRevision(skill.id, number),
    getSkillRevision(skill.id, number - 1),
    listSkillRevisions(skill.id, 1),
  ]);
  if (!revision) notFound();

  const t = await getTranslations('skills');
  const ts = await getTranslations('spaces');
  const tr = await getTranslations('reviews');
  const format = await getFormatter();
  const nameOf = await resolveActors(session.workspace.id, [{ type: revision.authorType, id: revision.authorId }]);
  const author = nameOf({ type: revision.authorType, id: revision.authorId });
  const before = previous ? skillMarkdown(previous) : '';
  const after = skillMarkdown(revision);
  const diff = diffText(before, after);
  const was = new Map(previous?.files.map((file) => [file.path, file.sha256]));
  const now = new Map(revision.files.map((file) => [file.path, file.sha256]));
  const files = [
    ...[...now].filter(([path]) => !was.has(path)).map(([path]) => ({ path, change: 'fileAdded' as const })),
    ...[...now].filter(([path, sha]) => was.has(path) && was.get(path) !== sha).map(([path]) => ({ path, change: 'fileChanged' as const })),
    ...[...was].filter(([path]) => !now.has(path)).map(([path]) => ({ path, change: 'fileRemoved' as const })),
  ];
  const isLatest = latest?.number === number;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHead
        title={t('revisionTitle', { number })}
        crumbsLabel={ts('breadcrumbLabel')}
        crumbs={[
          { label: space.name, href: spaceHref(space.key) },
          { label: t('title'), href: spaceSkillsHref(space.key) },
          { label: skill.name, href: spaceSkillHref(space.key, skill.slug) },
          { label: t('revisionTitle', { number }) },
        ]}
      >
        <p className="mt-3 text-muted-foreground">
          {author.type === 'agent' ? tr('byAgent', { name: author.label }) : author.label}, {formatDateTime(format, revision.createdAt)}
          {revision.restoredFrom === null ? null : `, ${t('revisionRestored', { number: revision.restoredFrom })}`}
        </p>
      </PageHead>

      {isLatest ? (
        <Alert>{t('revisionCurrent')}</Alert>
      ) : canWriteSpace(session, space.id) && space.archivedAt === null ? (
        <div>
          <RestoreSkillButton spaceKey={space.key} slug={skill.slug} number={number} />
        </div>
      ) : null}

      {files.length > 0 ? (
        <ul className="grid gap-1 text-sm">
          {files.map((file) => (
            <li key={file.path} className="break-all">
              {t(file.change)}: <span className="font-mono text-sm">{file.path}</span>
            </li>
          ))}
        </ul>
      ) : null}

      <DiffView
        diff={diff}
        newLineCount={splitLines(after).length}
        labels={{
          caption: t('revisionTitle', { number }),
          oldLine: tr('diffOldLine'),
          newLine: tr('diffNewLine'),
          before: String(number - 1),
          after: String(number),
          added: tr('diffAdded'),
          removed: tr('diffRemoved'),
          skipped: (count) => tr('diffSkipped', { count }),
          identical: tr('diffIdentical'),
          onlyLineEndings: tr('diffOnlyLineEndings'),
          coarse: tr('diffCoarse'),
        }}
      />
    </div>
  );
}
