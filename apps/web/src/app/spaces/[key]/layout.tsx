import Link from 'next/link';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { FolderNav } from '@/components/files/folder-nav';
import { SpaceSections } from '@/components/space-sections';
import { SpaceSidebar } from '@/components/space-sidebar';
import { PageTree } from '@/components/page-tree';
import type { PageTreeItem } from '@/components/page-tree';
import { buttonVariants } from '@/components/ui/button';
import { DetailsMenu } from '@/components/ui/details-menu';
import { menuDivider, menuItem, menuPanel } from '@/components/ui/menu';
import { loginHref } from '@/lib/login-href';
import { getStaleAnchorCounts } from '@/lib/anchors/service';
import { getActiveClaimsByPage } from '@/lib/claims/service';
import { countOpenDiscussions } from '@/lib/discussions/service';
import { countPendingPages } from '@/lib/reviews/service';
import { buildOverview, listStreams } from '@/lib/development/service';
import type { ClaimRecord } from '@/lib/claims/service';
import { listSpaceFolders } from '@/lib/files/folders';
import { getPageTree } from '@/lib/pages/service';
import { TREE_KIND_COOKIE, readTreeKind } from '@/lib/pages/tree-filter';
import { treeStorageKey } from '@/lib/pages/tree-view';
import type { PageTreeNode } from '@/lib/pages/service';
import { canManageSpace, canWriteSpace } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';
import {
  newSpacePageHref,
  spaceArchiveHref,
  spaceChangesHref,
  spaceDevelopmentHref,
  spaceDiscussionsHref,
  spaceFilesHref,
  spaceHref,
  spaceImportHref,
  spacePagesBase,
  spaceRulesHref,
  spaceSettingsHref,
  spaceSkillsHref,
  spaceTrashHref,
} from '@/lib/spaces/urls';
import { cn, formatDateTime } from '@/lib/utils';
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
  const tnav = await getTranslations('nav');
  const format = await getFormatter();
  const [tree, claims, staleAnchors, openDiscussions, pendingReviews, streams, folders] = await Promise.all([
    getPageTree(session.workspace.id, space.id),
    // One query each for the whole sidebar rather than one per node: presence
    // and anchor state are cheap only if they are read in bulk.
    getActiveClaimsByPage(session.workspace.id),
    getStaleAnchorCounts(session.workspace.id),
    countOpenDiscussions(session.workspace.id, [space.id]),
    countPendingPages(session.workspace.id, space.id),
    listStreams(session.workspace.id, space.id),
    listSpaceFolders(session.workspace.id, space.id),
  ]);
  const taway = await getTranslations('putAway');
  const tfiles = await getTranslations('files');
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

  const canWrite = !space.archivedAt && canWriteSpace(session, space.id);
  const canManage = canManageSpace(session, space.id);

  const head = (
    <div className="flex items-start gap-2">
      {space.icon ? (
        <span aria-hidden className="text-xl leading-7">
          {space.icon}
        </span>
      ) : null}
      <div className="grid min-w-0 flex-1">
        <Link href={spaceHref(space.key)} title={space.name} className="truncate font-semibold leading-7 hover:underline">
          {space.name}
        </Link>
        <p className="font-mono text-xs text-muted-foreground">
          {space.key}
          {space.archivedAt ? ` · ${ts('archivedBadge')}` : ''}
          {/* Said where the space is named, so nobody wonders why a colleague cannot find it. */}
          {space.restricted ? ` · ${ts('restrictedBadge')}` : ''}
        </p>
      </div>
      <DetailsMenu className="relative shrink-0">
        <summary
          aria-label={ts('menu')}
          title={ts('menu')}
          className="flex size-7 cursor-pointer list-none items-center justify-center rounded-(--radius-base) hover:bg-secondary max-lg:size-11"
        >
          <span aria-hidden>⋯</span>
        </summary>
        <div className={cn(menuPanel, 'right-0')}>
          {canManage ? (
            <Link href={spaceSettingsHref(space.key)} className={menuItem}>
              {ts('settings')}
            </Link>
          ) : null}
          {canWrite ? (
            <Link href={spaceImportHref(space.key)} className={menuItem}>
              {tnav('createImport')}
            </Link>
          ) : null}
          {canManage || canWrite ? <div className={menuDivider} /> : null}
          <Link href={spaceArchiveHref(space.key)} className={menuItem}>
            {taway('archiveTitle')}
          </Link>
          {canWriteSpace(session, space.id) ? (
            <Link href={spaceTrashHref(space.key)} className={menuItem}>
              {taway('trashTitle')}
            </Link>
          ) : null}
          <div className={menuDivider} />
          {/* Plain download links: the export endpoint answers with a file. */}
          <a href={`/api/v1/spaces/${space.key}/export?format=md`} className={menuItem}>
            {ts('exportZip')}
          </a>
          <a
            href={`/api/v1/spaces/${space.key}/export?format=md&files=latest`}
            className={menuItem}
            title={ts('exportZipWithFilesHint')}
          >
            {ts('exportZipWithFiles')}
          </a>
        </div>
      </DetailsMenu>
    </div>
  );

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-8 2xl:grid-cols-[19rem_minmax(0,1fr)]">
      <SpaceSidebar title={space.name} openLabel={ts('openSidebar')} closeLabel={ts('closeSidebar')} head={head}>
        <SpaceSections
          label={ts('sectionsLabel')}
          files={{
            label: tfiles('title'),
            href: spaceFilesHref(space.key),
            content: <FolderNav spaceKey={space.key} folders={folders} canCreate={canWrite} />,
          }}
          wiki={{
            label: ts('sectionWiki'),
            href: spaceHref(space.key),
            content: (
              <>
                {/* Rules and skills sit above the tree rather than inside it: they
                    are not pages of the project, they are how the project tells an
                    agent how to work in it. */}
                <nav aria-label={ts('sidebarResources')} className="grid gap-1 text-sm">
                  <Link
                    href={spaceRulesHref(space.key)}
                    className="flex items-center rounded-(--radius-base) px-2 py-1 font-medium hover:bg-secondary max-lg:min-h-11"
                  >
                    {trules('title')}
                  </Link>
                  <Link
                    href={spaceSkillsHref(space.key)}
                    className="flex items-center rounded-(--radius-base) px-2 py-1 font-medium hover:bg-secondary max-lg:min-h-11"
                  >
                    {tsk('title')}
                  </Link>
                  {/* The badge is the point of putting discussions here: somebody
                      arriving to work in this space should see that a question is
                      open before they start, not after they have changed something. */}
                  <Link
                    href={spaceDiscussionsHref(space.key)}
                    className="flex items-center justify-between gap-2 rounded-(--radius-base) px-2 py-1 font-medium hover:bg-secondary max-lg:min-h-11"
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
                    className="flex items-center justify-between gap-2 rounded-(--radius-base) px-2 py-1 font-medium hover:bg-secondary max-lg:min-h-11"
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
                    className="flex items-center justify-between gap-2 rounded-(--radius-base) px-2 py-1 font-medium hover:bg-secondary max-lg:min-h-11"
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
                  <h2 className="text-xs font-medium text-muted-foreground">{t('treeHeading')}</h2>
                  {canWrite ? (
                    <Link
                      href={newSpacePageHref(space.key)}
                      className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'h-7 px-2 max-lg:h-11 max-lg:px-3')}
                    >
                      {t('new')}
                    </Link>
                  ) : null}
                </div>
                <nav aria-label={t('treeHeading')}>
                  <PageTree
                    // One tree per space: what was typed in one is not left in the next.
                    key={space.id}
                    nodes={tree.map((node) => toTreeItem(node, claims, staleAnchors, labels))}
                    emptyLabel={t('empty')}
                    hrefBase={spacePagesBase(space.key)}
                    addHref={canWrite ? newSpacePageHref(space.key) : null}
                    canArrange={canWrite}
                    searchHref={`/search?space=${encodeURIComponent(space.key)}`}
                    storageKey={treeStorageKey(session.userId, space.key)}
                    initialKind={readTreeKind((await cookies()).get(TREE_KIND_COOKIE)?.value)}
                  />
                </nav>
              </>
            ),
          }}
        />
      </SpaceSidebar>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
