import Link from 'next/link';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { PageTree } from '@/components/page-tree';
import type { PageTreeItem } from '@/components/page-tree';
import { buttonVariants } from '@/components/ui/button';
import { loginHref } from '@/lib/login-href';
import { getStaleAnchorCounts } from '@/lib/anchors/service';
import { getActiveClaimsByPage } from '@/lib/claims/service';
import { countOpenDiscussions } from '@/lib/discussions/service';
import { countPendingPages } from '@/lib/reviews/service';
import { buildOverview, listStreams } from '@/lib/development/service';
import type { ClaimRecord } from '@/lib/claims/service';
import { getPageTree } from '@/lib/pages/service';
import { TREE_KIND_COOKIE, readTreeKind } from '@/lib/pages/tree-filter';
import type { PageTreeNode } from '@/lib/pages/service';
import { canManageSpace, canWriteSpace } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';
import {
  newSpacePageHref,
  spaceChangesHref,
  spaceDevelopmentHref,
  spaceDiscussionsHref,
  spaceHref,
  spacePagesBase,
  spaceRulesHref,
  spaceSettingsHref,
  spaceSkillsHref,
} from '@/lib/spaces/urls';
import { formatDateTime } from '@/lib/utils';
import { assertSameWorkspace } from '@/lib/workspace';
import { findSpaceByKey } from '@/lib/spaces/visibility';

export const dynamic = 'force-dynamic';

interface TreeLabels {
  claim: (claim: ClaimRecord) => string;
  staleAnchors: (count: number) => string;
}

function toTreeItem(
  node: PageTreeNode,
  claims: Map<string, ClaimRecord>,
  staleAnchors: Map<string, number>,
  labels: TreeLabels,
): PageTreeItem {
  const claim = claims.get(node.id);
  const stale = staleAnchors.get(node.id) ?? 0;
  return {
    id: node.id,
    title: node.title,
    path: node.path,
    kind: node.kind,
    claimLabel: claim ? labels.claim(claim) : null,
    staleAnchorCount: stale,
    staleAnchorLabel: stale > 0 ? labels.staleAnchors(stale) : null,
    children: node.children.map((child) => toTreeItem(child, claims, staleAnchors, labels)),
  };
}

/**
 * The space shell: the space's name on top, its page tree on the left, the
 * overview or a page on the right.
 *
 * The tree is read here, once per request, for every route inside the space —
 * the sidebar is the same on all of them, so rendering it in the layout keeps
 * each child page from querying it again.
 */
export default async function SpaceLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ key: string }>;
}) {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }

  const { key } = await params;
  const space = await findSpaceByKey(session, key);
  if (!space) {
    notFound();
  }
  // The lookup already scoped to the workspace; this re-asserts it on the row
  // about to be rendered. `/spaces/mobile` finds the space `MOBILE`; the page
  // views redirect to the canonical spelling.
  assertSameWorkspace(session.workspace.id, space.workspaceId);

  const t = await getTranslations('pages');
  const ts = await getTranslations('spaces');
  const ta = await getTranslations('anchors');
  const trules = await getTranslations('rules');
  const tsk = await getTranslations('skills');
  const tdis = await getTranslations('discussions');
  const trev = await getTranslations('reviews');
  const format = await getFormatter();
  const [tree, claims, staleAnchors, openDiscussions, pendingReviews, streams] = await Promise.all([
    getPageTree(session.workspace.id, space.id),
    // One query each for the whole sidebar rather than one per node: presence
    // and anchor state are cheap only if they are read in bulk.
    getActiveClaimsByPage(session.workspace.id),
    getStaleAnchorCounts(session.workspace.id),
    countOpenDiscussions(session.workspace.id, [space.id]),
    countPendingPages(session.workspace.id, space.id),
    listStreams(session.workspace.id, space.id),
  ]);
  // Merged into the default branch with no release to ship in: the thing a team
  // forgets, so it is counted where everybody looks.
  const mergedUnreleased = buildOverview(streams, []).mergedUnreleased.length;
  const tdev = await getTranslations('development');
  const openCount = openDiscussions.get(space.id) ?? 0;

  const labels: TreeLabels = {
    claim: (claim: ClaimRecord) =>
      t('claimHeldBy', {
        name: claim.holderLabel,
        since: formatDateTime(format, claim.createdAt) ?? '—',
      }),
    staleAnchors: (count: number) => ta('treeBadge', { count }),
  };

  return (
    <div className="grid gap-6">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div className="flex min-w-0 items-center gap-3">
          {space.icon ? (
            <span aria-hidden className="text-2xl leading-none">
              {space.icon}
            </span>
          ) : null}
          <div className="grid min-w-0 gap-0.5">
            <Link
              href={spaceHref(space.key)}
              className="truncate text-lg font-semibold tracking-tight hover:underline"
            >
              {space.name}
            </Link>
            <p className="font-mono text-xs text-muted-foreground">
              {space.key}
              {space.archivedAt ? ` · ${ts('archivedBadge')}` : ''}
              {/* Said where the space is named, so nobody wonders why a colleague cannot find it. */}
              {space.restricted ? ` · ${ts('restrictedBadge')}` : ''}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* A plain download link: the export endpoint answers with a file. */}
          <a
            href={`/api/v1/spaces/${space.key}/export?format=md`}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            {ts('exportZip')}
          </a>
          <a
            href={`/api/v1/spaces/${space.key}/export?format=md&files=latest`}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
            title={ts('exportZipWithFilesHint')}
          >
            {ts('exportZipWithFiles')}
          </a>
          {canManageSpace(session, space.id) ? (
            <Link
              href={spaceSettingsHref(space.key)}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              {ts('settings')}
            </Link>
          ) : null}
        </div>
      </header>

      <div className="grid gap-8 lg:grid-cols-[16rem_minmax(0,1fr)] 2xl:grid-cols-[19rem_minmax(0,1fr)]">
        <aside className="grid min-w-0 content-start gap-3">
          {/* Rules and skills sit above the tree rather than inside it: they
              are not pages of the project, they are how the project tells an
              agent how to work in it. */}
          <nav aria-label={ts('sidebarResources')} className="grid gap-1 text-sm">
            <Link
              href={spaceRulesHref(space.key)}
              className="rounded-(--radius-base) px-2 py-1 font-medium hover:bg-secondary"
            >
              {trules('title')}
            </Link>
            <Link
              href={spaceSkillsHref(space.key)}
              className="rounded-(--radius-base) px-2 py-1 font-medium hover:bg-secondary"
            >
              {tsk('title')}
            </Link>
            {/* The badge is the point of putting discussions here: somebody
                arriving to work in this space should see that a question is
                open before they start, not after they have changed something. */}
            <Link
              href={spaceDiscussionsHref(space.key)}
              className="flex items-center justify-between gap-2 rounded-(--radius-base) px-2 py-1 font-medium hover:bg-secondary"
            >
              <span>{tdis('title')}</span>
              {openCount > 0 ? (
                <span
                  aria-label={tdis('openBadgeLabel', { count: openCount })}
                  className="rounded-full border border-primary px-1.5 text-xs font-medium tabular-nums"
                >
                  {openCount}
                </span>
              ) : null}
            </Link>
            {/* The number is pages, not revisions: it is how many things there
                are to read, which is what somebody deciding whether to look
                now or later wants to know. */}
            <Link
              href={spaceDevelopmentHref(space.key)}
              className="flex items-center justify-between gap-2 rounded-(--radius-base) px-2 py-1 font-medium hover:bg-secondary"
            >
              <span>{tdev('title')}</span>
              {mergedUnreleased > 0 ? (
                <span
                  aria-label={tdev('mergedUnreleasedBadge', { count: mergedUnreleased })}
                  title={tdev('mergedUnreleasedBadge', { count: mergedUnreleased })}
                  className="rounded-full border border-warning px-1.5 text-xs font-medium tabular-nums"
                >
                  {mergedUnreleased}
                </span>
              ) : null}
            </Link>
            <Link
              href={spaceChangesHref(space.key)}
              className="flex items-center justify-between gap-2 rounded-(--radius-base) px-2 py-1 font-medium hover:bg-secondary"
            >
              <span>{trev('title')}</span>
              {pendingReviews > 0 ? (
                <span
                  aria-label={trev('pendingBadgeLabel', { count: pendingReviews })}
                  className="rounded-full border border-warning px-1.5 text-xs font-medium tabular-nums"
                >
                  {pendingReviews}
                </span>
              ) : null}
            </Link>
          </nav>

          <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
            <Link
              href={spaceHref(space.key)}
              className="text-xs font-medium uppercase tracking-wide text-muted-foreground hover:text-foreground"
            >
              {t('treeHeading')}
            </Link>
            {space.archivedAt || !canWriteSpace(session, space.id) ? null : (
              <Link
                href={newSpacePageHref(space.key)}
                className={buttonVariants({ variant: 'outline', size: 'sm' })}
              >
                {t('new')}
              </Link>
            )}
          </div>
          <nav aria-label={t('treeHeading')}>
            <PageTree
              nodes={tree.map((node) => toTreeItem(node, claims, staleAnchors, labels))}
              emptyLabel={t('empty')}
              hrefBase={spacePagesBase(space.key)}
              initialKind={readTreeKind((await cookies()).get(TREE_KIND_COOKIE)?.value)}
              filterLabels={{
                group: t('treeFilterLabel'),
                all: t('treeFilterAll'),
                technical: t('kind_technical'),
                human: t('kind_human'),
                none: t('treeFilterNone'),
              }}
            />
          </nav>
        </aside>
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
