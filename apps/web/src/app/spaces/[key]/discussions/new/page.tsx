import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { OpenDiscussionForm } from '../open-form';
import { PageHead } from '@/components/page-head';
import { MentionHint } from '@/components/mention-hint';
import { Alert } from '@/components/ui/card';
import { Section } from '@/components/ui/section';
import { loginHref } from '@/lib/login-href';
import { canCommentSpace } from '@/lib/roles';
import { readDiscussionPolicy } from '@/lib/discussions/retention';
import { getSessionContext } from '@/lib/session';
import { spaceDiscussionsHref, spaceHref } from '@/lib/spaces/urls';
import { findPage, findSpaceByKey } from '@/lib/spaces/visibility';
import { getStream } from '@/lib/development/service';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ key: string }>; searchParams: Promise<{ page?: string; stream?: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('discussions');
  return { title: t('createTitle') };
}

/**
 * Opening a discussion. The `page` query parameter prefills what the thread is
 * about, which is how the button on a page view carries its context across.
 */
export default async function NewDiscussionPage({ params, searchParams }: Props) {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }
  const space = await findSpaceByKey(session, (await params).key);
  if (!space) {
    notFound();
  }

  // Whoever may not comment has no business on a screen that writes. The action behind it
  // would refuse them anyway; this saves them filling in a form to find out.
  if (!canCommentSpace(session, space.id)) {
    redirect(spaceHref(space.key));
  }

  const t = await getTranslations('discussions');
  const ts = await getTranslations('spaces');
  const policy = readDiscussionPolicy(space.settings);

  const query = await searchParams;
  const requested = query.page;
  // `stream` makes the thread a problem of that line of development.
  const stream =
    query.stream && /^[0-9a-f-]{36}$/i.test(query.stream) ? await getStream(session.workspace.id, query.stream) : null;
  const streamHere = stream && stream.spaceId === space.id ? stream : null;
  // A page from another space, or one that has been deleted, simply does not
  // prefill: the thread is still worth opening.
  const about = requested ? await findPage(session, requested) : null;
  const page = about && about.spaceId === space.id && about.deletedAt === null ? about : null;

  if (space.archivedAt !== null) {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <PageHead title={t('createTitle')} crumbsLabel={ts('breadcrumbLabel')} crumbs={[{ label: space.name, href: spaceHref(space.key) }, { label: t('title'), href: spaceDiscussionsHref(space.key) }, { label: t('createTitle') }]} />
        <Alert tone="info">{t('archivedNoNew')}</Alert>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHead title={t('createTitle')} crumbsLabel={ts('breadcrumbLabel')} crumbs={[{ label: space.name, href: spaceHref(space.key) }, { label: t('title'), href: spaceDiscussionsHref(space.key) }, { label: t('createTitle') }]} lead={t('createIntro')} />

      <Section title={t('createFormHeading')} note={<p>{t('retentionSummary', { idleDays: policy.idleDays, retentionDays: policy.retentionDays, })}</p>}>
        <OpenDiscussionForm
          spaceKey={space.key}
          pageId={page?.id ?? null}
          pageTitle={page?.title ?? null}
          streamId={streamHere?.id ?? null}
          streamTitle={streamHere?.title ?? null}
          cancelHref={spaceDiscussionsHref(space.key)}
        />
        <div className="mt-3">
          <MentionHint />
        </div>
      </Section>
    </div>
  );
}
