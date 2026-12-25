import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { PageHead } from '@/components/page-head';
import { mentionLinker } from '@/lib/mentions/service';
import { CopyBlock } from '@/components/copy-block';
import { PageBody } from '@/components/page-body';
import { buttonVariants } from '@/components/ui/button';
import { Section } from '@/components/ui/section';
import { When } from '@/components/when';
import { Who } from '@/components/who';
import { loginHref } from '@/lib/login-href';
import { getAuthBaseUrl } from '@/lib/env';
import { goneLinks } from '@/lib/pages/gone-links';
import { renderMarkdown } from '@/lib/pages/markdown';
import { renderLabels } from '@/lib/pages/render-labels';
import { sectionDepth } from '@/lib/pages/sections';
import { resolveActors } from '@/lib/reviews/service';
import { canManageSpace, canWriteSpace } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';
import { spaceHref, spacePageEditHref, spacePageHref, spaceSettingsHref } from '@/lib/spaces/urls';
import { cn } from '@/lib/utils';
import { findPage, findSpaceByKey } from '@/lib/spaces/visibility';
import { issueLinker, readTrackers } from '@/lib/trackers/settings';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ key: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('rules');
  return { title: t('title') };
}

/**
 * The working rules of a space, as a page of their own.
 *
 * The address exists whether or not a page has been designated, so the sidebar
 * always has somewhere to point and a reader who follows it is told what is
 * missing rather than meeting a 404. What is shown is the designated page's
 * body, rendered like any other page — this view reads it, it does not own it.
 */
export default async function SpaceRulesPage({ params }: Props) {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }
  const space = await findSpaceByKey(session, (await params).key);
  if (!space) {
    notFound();
  }

  const t = await getTranslations('rules');
  const tp = await getTranslations('pages');
  const ts = await getTranslations('spaces');

  const designated = space.rulesPageId
    ? await findPage(session, space.rulesPageId)
    : null;
  const page = designated && designated.spaceId === space.id ? designated : null;

  const agentCall = `wiki.get_rules { "space": "${space.key}" }`;
  const restCall = `curl -H "Authorization: Bearer $CLEWWIKI_TOKEN" ${getAuthBaseUrl()}/api/v1/spaces/${space.key}/rules`;

  const crumbs = [{ label: space.name, href: spaceHref(space.key) }, { label: t('title') }];

  if (!page) {
    return (
      <div>
        <PageHead title={t('title')} lead={t('intro')} crumbsLabel={ts('breadcrumbLabel')} crumbs={crumbs} />
        <div className="sec">
          <div className="col-span-full grid max-w-[44rem] justify-items-start gap-3">
            <h2 className="sec-title">{t('emptyHeading')}</h2>
            <p className="text-lg text-muted-foreground">{t('emptyIntro')}</p>
            {canManageSpace(session, space.id) ? (
              <Link href={`${spaceSettingsHref(space.key)}#rules`} className={cn(buttonVariants(), 'mt-2')}>
                {t('setUp')}
              </Link>
            ) : (
              <p>{t('emptyEditor')}</p>
            )}
          </div>
        </div>
      </div>
    );
  }

  const html = await renderMarkdown(
    page.body,
    await renderLabels(),
    undefined,
    issueLinker(readTrackers(session.workspace)),
    await mentionLinker(session.workspace.id),
    undefined,
    { depth: sectionDepth(page.body), bylines: new Map() },
    await goneLinks(session.workspace.id, session.spaceIds, page.body),
  );
  const by = (await resolveActors(session.workspace.id, [{ type: page.updatedByType, id: page.updatedById }]))({
    type: page.updatedByType,
    id: page.updatedById,
  });

  return (
    <article>
      <PageHead
        title={t('title')}
        crumbsLabel={ts('breadcrumbLabel')}
        crumbs={crumbs}
        lead={t('intro')}
        actions={
          <>
            {canWriteSpace(session, space.id) && space.archivedAt === null && page.archivedAt === null ? (
              <Link href={spacePageEditHref(space.key, page.id)} className={buttonVariants({ size: 'sm' })}>
                {tp('edit')}
              </Link>
            ) : null}
            <Link href={spacePageHref(space.key, page.id)} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              {t('openPage')}
            </Link>
          </>
        }
      >
        <p className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-1 text-lg font-semibold">
          {page.title}
          <Who type={by.type} id={by.id} name={by.label} className="font-normal">
            <When at={page.updatedAt} />
          </Who>
        </p>
      </PageHead>

      {page.body.trim() === '' ? <p className="mb-9 text-lg">{t('emptyBody')}</p> : <PageBody html={html} />}

      <Section titleId="agents-read" title={t('howAgentsReadIt')} note={<p>{t('howAgentsReadItIntro')}</p>}>
        <div className="grid gap-4">
          <CopyBlock code={agentCall} label={t('mcpLabel')} />
          <CopyBlock code={restCall} label={t('restLabel')} wrap />
        </div>
      </Section>
    </article>
  );
}
