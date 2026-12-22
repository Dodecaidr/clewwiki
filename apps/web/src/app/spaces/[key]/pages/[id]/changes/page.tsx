import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { getFormatter, getTranslations } from 'next-intl/server';
import { splitLines } from '@clewwiki/content/diff';
import type { Metadata } from 'next';

import { ReviewForm } from './review-form';
import { ChangeNav } from '@/components/change-nav';
import { CompareViewLinks } from '@/components/compare-view-links';
import { DiffView, countChanges } from '@/components/diff-view';
import { RenderedDiffView } from '@/components/rendered-diff-view';
import { Alert, Card, CardBody, CardHeader, CardTitle } from '@/components/ui/card';
import { loginHref } from '@/lib/login-href';
import { canWriteSpace } from '@/lib/roles';
import { isPageServiceError } from '@/lib/pages/errors';
import { renderLabels } from '@/lib/pages/render-labels';
import { renderedDiff } from '@/lib/pages/rendered-diff';
import { diffPageVersions, getPageReviewState, listRangeAuthors } from '@/lib/reviews/service';
import type { VersionDiff } from '@/lib/reviews/service';
import { getSessionContext } from '@/lib/session';
import {
  spaceChangesHref,
  spacePageChangesHref,
  spacePageHistoryHref,
  spacePageHref,
  spacePageVersionHref,
} from '@/lib/spaces/urls';
import { formatDateTime } from '@/lib/utils';
import { COMPARE_COOKIE, readCompareView } from '@/lib/view/prefs';
import { assertSameWorkspace } from '@/lib/workspace';
import { findSpaceByKey } from '@/lib/spaces/visibility';

export const dynamic = 'force-dynamic';

type Props = {
  params: Promise<{ key: string; id: string }>;
  searchParams: Promise<{ from?: string; to?: string; decided?: string; view?: string; all?: string }>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toVersion(value: string | undefined): number | null {
  if (value === undefined || !/^\d{1,9}$/.test(value)) return null;
  return Number(value);
}

/** Neighbouring changed blocks are one change to step to. */
function groupCount(blocks: readonly { kind: string }[]): number {
  return blocks.filter(
    (block, index) => block.kind !== 'same' && (index === 0 || blocks[index - 1]!.kind === 'same'),
  ).length;
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('reviews');
  return { title: t('compareTitle') };
}

/**
 * Two versions of a page: as the page reads with the changes marked in it, as
 * Markdown lines, or in two columns.
 *
 * Opened without versions it shows what is waiting for a review — the baseline
 * against the current version — and that comparison, and only that one, carries
 * the accept and revert buttons: a decision is about everything since the
 * baseline, so it is offered where everything since the baseline is on screen.
 */
export default async function PageChangesPage({ params, searchParams }: Props) {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }
  const { key, id } = await params;
  if (!UUID.test(id)) notFound();
  const space = await findSpaceByKey(session, key);
  if (!space) notFound();

  let state;
  try {
    state = await getPageReviewState(session.workspace.id, id);
  } catch (error) {
    if (isPageServiceError(error) && error.code === 'not_found') notFound();
    throw error;
  }
  const { page } = state;
  assertSameWorkspace(session.workspace.id, page.workspaceId);
  if (page.spaceId !== space.id) notFound();

  const t = await getTranslations('reviews');
  const format = await getFormatter();
  const query = await searchParams;

  let to = toVersion(query.to) ?? page.version;
  let from =
    toVersion(query.from) ?? (state.pending ? state.baselineVersion : Math.max(0, to - 1));
  // Two versions picked in the list, in whichever order.
  if (from > to) [from, to] = [to, from];
  if (from === to && to > 0) redirect(spacePageVersionHref(space.key, page.id, to));

  const wanted = readCompareView(query.view ?? (await cookies()).get(COMPARE_COOKIE)?.value);
  const showAll = query.all === '1';

  let result: VersionDiff;
  try {
    result = await diffPageVersions(session.workspace.id, page.id, from, to, {
      context: showAll ? Number.MAX_SAFE_INTEGER : undefined,
    });
  } catch (error) {
    if (isPageServiceError(error)) redirect(spacePageHistoryHref(space.key, page.id));
    throw error;
  }

  const isPendingRange = state.pending && from === state.baselineVersion && to === page.version;
  const decision = state.reviews.find(
    (review) => review.fromVersion === from && review.toVersion === to,
  );
  const [authors, rendered] = await Promise.all([
    listRangeAuthors(session.workspace.id, page.id, from, to),
    wanted === 'page' && !result.diff.identical
      ? renderedDiff(result.from?.body ?? '', result.to.body, await renderLabels())
      : null,
  ]);
  // A page too long to compare as it is displayed is compared as Markdown.
  const view = wanted === 'page' && !rendered && !result.diff.identical ? 'source' : wanted;
  const changes = rendered ? groupCount(rendered.blocks) : countChanges(result.diff);
  const here = spacePageChangesHref(space.key, page.id, { from, to });
  const labels = {
    caption: t('diffCaption', { from, to }),
    oldLine: t('diffOldLine'),
    newLine: t('diffNewLine'),
    before: t('versionShort', { version: from }),
    after: t('versionShort', { version: to }),
    added: t('diffAdded'),
    removed: t('diffRemoved'),
    skipped: (count: number) => t('diffSkipped', { count }),
    identical: t('diffIdentical'),
    onlyLineEndings: t('diffOnlyLineEndings'),
    coarse: t('diffCoarse'),
  };
  const newLineCount = splitLines(result.to.body).length;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <div className="grid gap-2">
        <p className="text-xs text-muted-foreground">
          <Link href={spacePageHref(space.key, page.id)} className="underline underline-offset-2">
            {page.title}
          </Link>
          {' · '}
          <Link
            href={spacePageHistoryHref(space.key, page.id)}
            className="underline underline-offset-2"
          >
            {t('historyLink')}
          </Link>
          {' · '}
          <Link href={spaceChangesHref(space.key)} className="underline underline-offset-2">
            {t('title')}
          </Link>
        </p>
        <h1 className="text-2xl font-semibold tracking-tight">
          {from === 0
            ? t('compareHeadingCreated', { to })
            : t('compareHeading', { from, to })}
        </h1>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span className="font-mono tabular-nums">
            <span className="text-success">+{result.diff.stats.added}</span>{' '}
            <span className="text-destructive">−{result.diff.stats.removed}</span>
          </span>
          <span>{formatDateTime(format, result.to.createdAt)}</span>
          <span>
            {authors
              .map((author) => (author.type === 'agent' ? t('byAgent', { name: author.label }) : author.label))
              .join(', ')}
          </span>
          {(from > 0 ? [from, to] : [to]).map((version) => (
            <Link
              key={version}
              href={spacePageVersionHref(space.key, page.id, version)}
              className="underline underline-offset-2"
            >
              {t('openVersionN', { version })}
            </Link>
          ))}
        </p>
        {to - from === 1 && result.to.note ? <p className="text-sm">{result.to.note}</p> : null}
      </div>

      {query.decided && decision ? (
        <Alert tone="success">
          {decision.decision === 'accepted'
            ? t('decidedAccepted')
            : t('decidedReverted', { version: decision.resultVersion ?? page.version })}
        </Alert>
      ) : null}

      {state.pending && !isPendingRange ? (
        <Alert tone="info">
          {t('pendingElsewhere')}{' '}
          <Link href={spacePageChangesHref(space.key, page.id)} className="underline underline-offset-2">
            {t('reviewLink')}
          </Link>
        </Alert>
      ) : null}

      {result.titleChanged && result.from ? (
        <p className="text-sm">
          {t('titleChanged')}: <del className="diff-del">{result.from.title}</del>{' '}
          <ins className="diff-ins">{result.to.title}</ins>
        </p>
      ) : null}
      {result.moved ? (
        <p className="break-all text-sm">
          {t('movedFromTo', { from: result.moved.from, to: result.moved.to ?? page.path })}
        </p>
      ) : null}
      {result.summaryChanged ? <p className="text-sm text-muted-foreground">{t('summaryChanged')}</p> : null}

      {result.diff.identical ? null : (
        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-background py-2">
          <CompareViewLinks current={wanted} base={here} />
          {changes > 0 ? <ChangeNav key={`${view}-${from}-${to}`} count={changes} /> : null}
          {view !== 'page' && !result.diff.onlyLineEndings ? (
            <Link
              href={`${here}&view=${view}${showAll ? '' : '&all=1'}`}
              scroll={false}
              className="text-sm underline underline-offset-2"
            >
              {showAll ? t('showChangesOnly') : t('showAll')}
            </Link>
          ) : null}
        </div>
      )}
      {view !== wanted ? <Alert tone="info">{t('tooLongForPage')}</Alert> : null}

      {rendered ? (
        <>
          {rendered.sourceOnly ? <Alert tone="info">{t('sourceOnly')}</Alert> : null}
          <RenderedDiffView blocks={rendered.blocks} />
        </>
      ) : view === 'columns' && !result.diff.identical ? (
        <>
          <div className="hidden lg:block">
            <DiffView diff={result.diff} labels={labels} newLineCount={newLineCount} columns />
          </div>
          <div className="lg:hidden">
            <DiffView diff={result.diff} labels={labels} newLineCount={newLineCount} />
          </div>
        </>
      ) : (
        <DiffView diff={result.diff} labels={labels} newLineCount={newLineCount} />
      )}

      {isPendingRange && canWriteSpace(session, space.id) ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('decideHeading')}</CardTitle>
          </CardHeader>
          <CardBody>
            <ReviewForm
              pageId={page.id}
              version={page.version}
              canRevert={state.baselineVersion > 0}
              baselineVersion={state.baselineVersion}
            />
          </CardBody>
        </Card>
      ) : null}

      {decision ? (
        <Card>
          <CardBody className="grid gap-1 text-sm">
            <p>
              {decision.decision === 'accepted'
                ? t('decisionAcceptedBy', { name: decision.reviewerLabel })
                : t('decisionRevertedBy', { name: decision.reviewerLabel })}
              <span className="text-muted-foreground">
                {' · '}
                {formatDateTime(format, decision.createdAt)}
              </span>
            </p>
            {decision.note ? <p className="whitespace-pre-wrap text-muted-foreground">{decision.note}</p> : null}
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
