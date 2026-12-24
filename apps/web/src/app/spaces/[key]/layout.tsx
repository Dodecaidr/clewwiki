import Link from 'next/link';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { FolderNav } from '@/components/files/folder-nav';
import { Icon } from '@/components/icons';
import { SectionLink } from '@/components/section-link';
import { SiteLinks, getManageState } from '@/components/site-links';
import { SpaceSections } from '@/components/space-sections';
import { SpaceSidebar } from '@/components/space-sidebar';
import { ThreadLink } from '@/components/thread-link';
import { PageTree } from '@/components/page-tree';
import type { PageTreeItem } from '@/components/page-tree';
import { buttonVariants } from '@/components/ui/button';
import { DetailsMenu } from '@/components/ui/details-menu';
import { menuDivider, menuItem, menuPanel } from '@/components/ui/menu';
import { holderName } from '@/lib/collab/label';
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
import { getViewPrefs } from '@/lib/view/server';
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
  const tc = await getTranslations('common');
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
        name: holderName(claim.holderLabel),
        since: formatDateTime(format, claim.createdAt) ?? '—',
      }),
    staleAnchors: (count: number) => ta('treeBadge', { count }),
  };

  const [view, manage] = await Promise.all([getViewPrefs(), getManageState(session)]);
  const canWrite = !space.archivedAt && canWriteSpace(session, space.id);
  const canManage = canManageSpace(session, space.id);

  const head = (
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1">
        <p className="flex min-h-9 flex-wrap items-baseline gap-x-1.5 leading-9">
          {space.icon ? <span aria-hidden>{space.icon}</span> : null}
          <Link
            href={spaceHref(space.key)}
            className="min-w-0 text-xl font-bold leading-7 tracking-tight [overflow-wrap:anywhere] hover:underline"
          >
            {space.name}
          </Link>
          <span className="font-mono text-sm text-muted-foreground">{space.key}</span>
        </p>
        {/* Said where the space is named, so nobody wonders why a colleague cannot find it. */}
        {space.archivedAt || space.restricted ? (
          <p className="text-sm text-muted-foreground">
            {[space.archivedAt ? ts('archivedBadge') : null, space.restricted ? ts('restrictedBadge') : null]
              .filter(Boolean)
              .join(', ')}
          </p>
        ) : null}
      </div>
      <DetailsMenu className="relative shrink-0">
        <summary
          aria-label={ts('menu')}
          title={ts('menu')}
          className="flex size-9 cursor-pointer list-none items-center justify-center hover:bg-secondary max-lg:size-11"
        >
          <Icon name="more" className="size-5" />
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
    <div className="space-shell relative grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[18rem_minmax(0,1fr)]">
      {/* Past the tree as well, which the link at the top of the page leads to. */}
      <a href="#space-main" className="skip-link">
        {tc('skipTree')}
      </a>
      <SpaceSidebar title={space.name} closeLabel={ts('closeSidebar')} head={head}>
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
                <nav aria-label={ts('sidebarResources')} className="grid grid-cols-2 gap-x-4">
                  <SectionLink href={spaceRulesHref(space.key)} label={trules('title')} />
                  <SectionLink href={spaceSkillsHref(space.key)} label={tsk('title')} />
                  {/* The badge is the point of putting discussions here: somebody
                      arriving to work in this space should see that a question is
                      open before they start, not after they have changed something. */}
                  <SectionLink
                    href={spaceDiscussionsHref(space.key)}
                    label={tdis('title')}
                    count={openCount}
                    countLabel={tdis('openBadgeLabel', { count: openCount })}
                  />
                  <SectionLink
                    href={spaceDevelopmentHref(space.key)}
                    label={tdev('title')}
                    count={mergedUnreleased}
                    countLabel={tdev('mergedUnreleasedBadge', { count: mergedUnreleased })}
                  />
                  {/* The number is pages, not revisions: it is how many things there
                      are to read, which is what somebody deciding whether to look
                      now or later wants to know. */}
                  <SectionLink
                    href={spaceChangesHref(space.key)}
                    label={trev('title')}
                    count={pendingReviews}
                    countLabel={trev('pendingBadgeLabel', { count: pendingReviews })}
                  />
                </nav>

                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-muted-foreground">{t('treeHeading')}</h2>
                  {canWrite ? (
                    <Link
                      href={newSpacePageHref(space.key)}
                      className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'px-2.5')}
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
        {/* The bar's links, for the drawer that stands in for its menu. */}
        <div className="border-t border-border pt-2 lg:hidden [&_a]:px-0 [&_p]:px-0">
          <SiteLinks isAdmin={session.role === 'admin'} showStatus={manage.showStatus} showOrgs={manage.showOrgs} pendingRequests={manage.pendingRequests} />
        </div>
      </SpaceSidebar>
      <div id="space-main" tabIndex={-1} className="space-main min-w-0 outline-none border-foreground lg:border-l-2">
        <div className={cn('screen', view.width === 'wide' ? 'max-w-[96rem]' : 'max-w-[72rem]')}>{children}</div>
      </div>
      <ThreadLink />
    </div>
  );
}
