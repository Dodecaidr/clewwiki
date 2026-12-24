import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { ImportForm } from './import-form';
import { PageHead } from '@/components/page-head';
import { Section } from '@/components/ui/section';
import { loginHref } from '@/lib/login-href';
import { getImportMaxUploadMb } from '@/lib/env';
import { Alert } from '@/components/ui/card';
import { listImports } from '@/lib/imports/service';
import { canWriteSpace } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';
import { spaceHref, spaceImportHref, spaceImportRunHref } from '@/lib/spaces/urls';
import { formatDateTime } from '@/lib/utils';
import { findSpaceByKey } from '@/lib/spaces/visibility';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('imports');
  return { title: t('title') };
}

/**
 * Bringing documentation in from somewhere else.
 *
 * The page is deliberately two things at once: the form that starts an import,
 * and the list of the ones already run. An import is not instantaneous and it
 * is not automatic — it waits for a review — so a person who started one
 * yesterday needs somewhere to come back to.
 */
export default async function SpaceImportPage({ params }: { params: Promise<{ key: string }> }) {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }
  const space = await findSpaceByKey(session, (await params).key);
  if (!space) {
    notFound();
  }

  const t = await getTranslations('imports');
  const ts = await getTranslations('spaces');
  const format = await getFormatter();

  if (!canWriteSpace(session, space.id)) {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <PageHead title={t('title')} crumbsLabel={ts('breadcrumbLabel')} crumbs={[{ label: space.name, href: spaceHref(space.key) }, { label: t('title') }]} />
        <Alert tone="info">{t('editorOnly')}</Alert>
      </div>
    );
  }

  if (space.archivedAt !== null) {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <PageHead title={t('title')} crumbsLabel={ts('breadcrumbLabel')} crumbs={[{ label: space.name, href: spaceHref(space.key) }, { label: t('title') }]} />
        <Alert tone="info">{t('archived')}</Alert>
      </div>
    );
  }

  const previous = await listImports(session.workspace.id, { spaceId: space.id, limit: 10 });

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHead title={t('title')} crumbsLabel={ts('breadcrumbLabel')} crumbs={[{ label: space.name, href: spaceHref(space.key) }, { label: t('title') }]} lead={t('intro')}>
        <p className="mt-3 max-w-2xl text-sm text-muted-foreground">{t('stagedNotice')}</p>
      </PageHead>

      <Section title={t('formHeading')} note={<p>{t('formIntro')}</p>}>
        <ImportForm
          spaceKey={space.key}
          reviewBase={spaceImportHref(space.key)}
          uploadLimitMb={getImportMaxUploadMb()}
        />
      </Section>

      {previous.length === 0 ? null : (
        <Section title={t('previousHeading')}>
          <ul className="grid gap-3 text-sm">
            {previous.map((record) => (
              <li key={record.id} className="grid gap-0.5">
                <Link
                  href={spaceImportRunHref(space.key, record.id)}
                  className="font-medium underline-offset-2 hover:underline"
                >
                  {t(`source_${record.source}`)}, {t(`status_${record.status}`)}
                </Link>
                <span className="text-sm text-muted-foreground">
                  {formatDateTime(format, record.createdAt)}
                  {typeof record.stats['parsed'] === 'number'
                    ? ` · ${t('parsedCount', { count: record.stats['parsed'] })}`
                    : ''}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
