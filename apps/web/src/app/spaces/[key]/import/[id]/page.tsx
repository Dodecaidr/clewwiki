import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { ImportReview } from './review';
import type { ReviewItem } from './review';
import { PageHead } from '@/components/page-head';
import { Alert } from '@/components/ui/card';
import { buttonVariants } from '@/components/ui/button';
import { Section } from '@/components/ui/section';
import { loginHref } from '@/lib/login-href';
import { listImportItems, previewImport } from '@/lib/imports/service';
import { canWriteSpace } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';
import { spaceHref, spaceImportHref, spaceImportRunHref, spacePageHref } from '@/lib/spaces/urls';
import { findPage, findSpaceByKey } from '@/lib/spaces/visibility';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ key: string; id: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('imports');
  return { title: t('reviewTitle') };
}

/**
 * One import.
 *
 * The same address serves three states, because they are three stages of one
 * thing: the review while it waits, a note while it runs, and the result once
 * it has been applied — every page created, with a link, and everything skipped
 * with the reason it was skipped.
 */
export default async function ImportRunPage({ params }: Props) {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }
  const { key, id } = await params;
  const space = await findSpaceByKey(session, key);
  if (!space) {
    notFound();
  }

  const t = await getTranslations('imports');
  const ts = await getTranslations('spaces');

  if (!canWriteSpace(session, space.id)) {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <PageHead title={t('reviewTitle')} crumbsLabel={ts('breadcrumbLabel')} crumbs={[{ label: space.name, href: spaceHref(space.key) }, { label: t('title'), href: spaceImportHref(space.key) }, { label: t('reviewTitle') }]} />
        <Alert tone="info">{t('editorOnly')}</Alert>
      </div>
    );
  }

  const preview = await previewImport(session.workspace.id, id).catch(() => null);
  if (!preview || preview.import.spaceId !== space.id) {
    notFound();
  }

  const header = (
    <PageHead
      title={t('reviewTitle')}
      crumbsLabel={ts('breadcrumbLabel')}
      crumbs={[
        { label: space.name, href: spaceHref(space.key) },
        { label: t('title'), href: spaceImportHref(space.key) },
        { label: t('reviewTitle') },
      ]}
    >
      <p className="mt-3 text-muted-foreground">
        {t(`source_${preview.import.source}`)}, {t(`status_${preview.import.status}`)}
      </p>
    </PageHead>
  );

  if (preview.import.status === 'failed') {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        {header}
        <Alert tone="error">{preview.import.error ?? t('errorGeneric')}</Alert>
      </div>
    );
  }

  if (preview.import.status === 'running' || preview.import.status === 'pending') {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        {header}
        <Alert tone="info">{t('running')}</Alert>
      </div>
    );
  }

  if (preview.import.status === 'cancelled') {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        {header}
        <Alert tone="info">{t('cancelled')}</Alert>
      </div>
    );
  }

  if (preview.import.status === 'applied') {
    const items = await listImportItems(preview.import.id);
    const created = items.filter((item) => item.createdPageId !== null);
    const skipped = items.filter((item) => item.createdPageId === null);
    const titles = new Map<string, string>();
    for (const item of created) {
      const page = item.createdPageId ? await findPage(session, item.createdPageId) : null;
      if (page) titles.set(item.id, page.title);
    }

    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        {header}
        <Section title={t('resultCreated', { count: created.length })}>
          {created.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('resultNothing')}</p>
          ) : (
            <ul className="grid gap-2 text-sm">
              {created.map((item) => (
                <li key={item.id} className="grid gap-0.5">
                  <Link
                    href={spacePageHref(space.key, item.createdPageId ?? '')}
                    className="font-medium underline-offset-2 hover:underline"
                  >
                    {titles.get(item.id) ?? item.title}
                  </Link>
                  <span className="font-mono text-sm text-muted-foreground">{item.targetPath}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>

        {skipped.length === 0 ? null : (
          <Section title={t('resultSkipped', { count: skipped.length })} note={<p>{t('resultSkippedIntro')}</p>}>
            <ul className="grid gap-2 text-sm">
              {skipped.map((item) => (
                <li key={item.id} className="grid gap-0.5">
                  <span className="font-medium">{item.title}</span>
                  <span className="font-mono text-sm text-muted-foreground">{item.targetPath}</span>
                  <span className="text-sm text-muted-foreground">
                    {item.decision === 'skip' ? t('skipReasonDecision') : t('skipReasonBlocked')}
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        )}

        <Link href={`/spaces/${encodeURIComponent(space.key)}`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
          {t('backToSpace')}
        </Link>
      </div>
    );
  }

  // `needs_review`: the tree, the warnings, and the decisions.
  const depths = new Map<string, number>();
  const items: ReviewItem[] = preview.items.map((item) => {
    const depth = item.parentSourceId === null ? 0 : (depths.get(item.parentSourceId) ?? 0) + 1;
    depths.set(item.sourceId, depth);
    return {
      id: item.id,
      sourceId: item.sourceId,
      parentSourceId: item.parentSourceId,
      title: item.title,
      targetPath: item.targetPath,
      decision: item.decision,
      warnings: item.warnings,
      markdown: item.preview,
      conflictPageId: item.conflictPageId,
      claimedBy: item.claimedBy,
      depth,
    };
  });

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      {header}
      <Alert tone="info">
        {t('reviewIntro', {
          parsed: preview.items.length,
          conflicts: preview.counts.conflicts,
          warnings: preview.items.reduce((total, item) => total + item.warnings.length, 0),
          images: Number(preview.import.stats['images'] ?? 0),
          files: Number(preview.import.stats['files'] ?? 0),
          versions: Number(preview.import.stats['file_versions'] ?? 0),
        })}
      </Alert>
      {preview.import.source === 'pdf' ? <Alert tone="info">{t('pdfNotice')}</Alert> : null}

      <Section title={t('treeHeading')} note={<p>{t('treeIntro')}</p>}>
        <ImportReview
          importId={preview.import.id}
          items={items}
          resultHref={spaceImportRunHref(space.key, preview.import.id)}
        />
      </Section>
    </div>
  );
}
