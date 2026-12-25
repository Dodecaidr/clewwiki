import Link from 'next/link';
import { markdownTables } from '@clewwiki/import/sheets';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { AnchorPanel } from './anchor-panel';
import { FilesPanel } from './files-panel';
import type { FilesPanelItem } from './files-panel';
import { ImagePanel } from './image-panel';
import type { AnchorPanelItem, AnchorPanelLabels } from './anchor-panel';
import { ArchivePageButton } from './archive-button';
import { BacklinksSection } from './backlinks-section';
import { DeletePageButton } from './delete-button';
import { mentionLinker } from '@/lib/mentions/service';
import { Icon } from '@/components/icons';
import { PageTop, titleSize } from '@/components/page-head';
import { PageOutline } from '@/components/page-outline';
import { PageBody } from '@/components/page-body';
import { PutAwayActions } from '@/components/put-away-actions';
import { buttonVariants } from '@/components/ui/button';
import { Alert } from '@/components/ui/card';
import { CopyItem } from '@/components/copy-item';
import { DetailsMenu } from '@/components/ui/details-menu';
import { menuDivider, menuHeading, menuItem, menuPanel } from '@/components/ui/menu';
import { Section } from '@/components/ui/section';
import { When } from '@/components/when';
import { Mark, Who } from '@/components/who';
import { WatchButton } from '@/components/watch-button';
import { holderName, isLiveSession } from '@/lib/collab/label';
import { loginHref } from '@/lib/login-href';
import { getFallbackShare, listAnchorsForPage } from '@/lib/anchors/service';
import { imageHref, referencedImageIds } from '@/lib/images/detect';
import { listImagesForPage } from '@/lib/images/service';
import { fileHref, fileVersionHref } from '@/lib/files/api';
import { listFileVersionsForPage, listPageFiles } from '@/lib/files/service';
import { readableSize } from '@/lib/files/size';
import { filesEnabled } from '@/lib/files/store';
import { isWatching } from '@/lib/files/watches';
import type { AnchorRecord } from '@/lib/anchors/service';
import { getSectionAuthors, sectionDepth } from '@/lib/pages/sections';
import { initials } from '@/lib/people/initials';
import { getWhen } from '@/lib/when';
import { getActiveClaimsForPage, getActiveNotesForPage } from '@/lib/claims/service';
import { listOpenDiscussionsForPage } from '@/lib/discussions/service';
import { goneLinks } from '@/lib/pages/gone-links';
import { renderMarkdown } from '@/lib/pages/markdown';
import type { Outline } from '@/lib/pages/markdown';
import { listBacklinks } from '@/lib/pages/backlinks';
import { countPagesBelow } from '@/lib/pages/places';
import { renderLabels } from '@/lib/pages/render-labels';
import { getAncestors } from '@/lib/pages/service';
import { getPageReviewState, resolveActors } from '@/lib/reviews/service';
import { listPageComments } from '@/lib/comments/service';
import { paragraphsOf } from '@/lib/pages/paragraphs';
import { CommentableBody } from '@/components/commentable-body';
import { CommentsPanel } from '@/components/comments-panel';
import { readRepositorySettings } from '@/lib/repository/settings';
import { roomParticipants } from '@/lib/collab/rooms';
import { draftTypedAt, hasUnsavedText } from '@/lib/collab/unsaved';
import { canCommentSpace, canDeleteInSpace, canManageSpace, canWriteSpace } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';
import { getLivePresence } from '@/lib/presence/live';
import { getIssueSummaries } from '@/lib/trackers/service';
import { findIssueKeys, issueLinker, issueUrl, readTrackers, trackerForKey } from '@/lib/trackers/settings';
import { ConfirmPageButton } from '@/components/confirm-page-button';
import { confirmedSinceWritten } from '@/lib/pages/serialize';
import { PresenceHeartbeat } from '@/components/presence-heartbeat';
import {
  newSpaceDiscussionHref,
  newSpacePageHref,
  spaceDiscussionHref,
  spaceHref,
  spacePageChangesHref,
  spacePageEditHref,
  spacePageMoveHref,
  spacePageHistoryHref,
  spacePageHref,
} from '@/lib/spaces/urls';
import { assertSameWorkspace } from '@/lib/workspace';
import { cn, formatDateTime } from '@/lib/utils';
import { findPage, findSpaceById } from '@/lib/spaces/visibility';

export const dynamic = 'force-dynamic';

type Props = {
  params: Promise<{ key: string; id: string }>;
  searchParams: Promise<{ restored?: string }>;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function loadPage(id: string) {
  const session = await getSessionContext();
  if (!session) return null;
  if (!UUID_PATTERN.test(id)) return null;

  const page = await findPage(session, id);
  if (!page) return null;

  // The query already scoped to the workspace; this re-asserts it on the row
  // about to be rendered, so a change to the query cannot quietly widen what
  // this screen shows.
  assertSameWorkspace(session.workspace.id, page.workspaceId);
  const space = await findSpaceById(session, page.spaceId);
  if (!space) return null;
  return { session, page, space };
}

type AnchorTranslator = Awaited<ReturnType<typeof getTranslations<'anchors'>>>;

/**
 * Turns the stored `detail` blob into one sentence a reader can act on.
 *
 * The blob is JSON written by whichever release last checked the anchor, so
 * every field is read defensively: an older row must not be able to break the
 * page it belongs to.
 */
function describeAnchorDetail(
  anchor: AnchorRecord,
  ta: AnchorTranslator,
): string | null {
  const detail = anchor.detail;
  if (!detail) return null;

  const text = (key: string): string | null => {
    const value = detail[key];
    return typeof value === 'string' ? value : null;
  };

  switch (detail.reason) {
    case 'body_changed':
      return ta('detailBodyChanged');
    case 'moved':
      return ta('detailMoved', { file: text('moved_to') ?? anchor.fileHint });
    case 'renamed':
      return ta('detailRenamed', { name: text('renamed_to') ?? '' });
    case 'moved_and_renamed':
      return ta('detailMovedRenamed', {
        file: text('moved_to') ?? anchor.fileHint,
        name: text('renamed_to') ?? '',
      });
    case 'file_missing':
      return ta('detailFileMissing', { file: text('file') ?? anchor.fileHint });
    case 'declaration_missing':
      return ta('detailDeclarationMissing');
    case 'range_changed':
      return ta('detailRangeChanged');
    case 'range_missing':
      return ta('detailRangeMissing');
    default:
      return null;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const loaded = await loadPage((await params).id);
  return { title: loaded?.page.title ?? 'clewwiki' };
}

export default async function PageView({ params, searchParams }: Props) {
  const { key, id } = await params;
  const { restored } = await searchParams;
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }

  const loaded = await loadPage(id);
  if (!loaded) {
    notFound();
  }

  const { page, space } = loaded;
  // A page is addressed under its own space. A link carrying another key — an
  // old bookmark, a hand-edited URL — goes to where the page actually is.
  if (key !== space.key) {
    redirect(spacePageHref(space.key, page.id));
  }
  const t = await getTranslations('pages');
  const ts = await getTranslations('spaces');
  const told = await getTranslations('oldPages');
  const taway = await getTranslations('putAway');
  const format = await getFormatter();

  const [
    comments,
    linked,
    activeClaims,
    notes,
    pageAnchors,
    fallbackShare,
    ancestors,
    openDiscussions,
    review,
    pageImages,
    pageFiles,
    pageFileVersions,
    watchingPage,
    nameOf,
    below,
    backlinks,
  ] = await Promise.all([
      listPageComments(session.workspace.id, page.id, 'all'),
      page.linkedPageId
        ? findPage(session, page.linkedPageId)
        : Promise.resolve(null),
      getActiveClaimsForPage(session.workspace.id, page.id),
      getActiveNotesForPage(session.workspace.id, page.id),
      // The state the last check left behind, not a fresh one. Rendering a page
      // must not wait on a network fetch of somebody's repository; "Check now"
      // is the button that asks for that deliberately.
      listAnchorsForPage(session.workspace.id, page.id),
      getFallbackShare(session.workspace.id, space.id),
      getAncestors(session.workspace.id, page),
      listOpenDiscussionsForPage(session.workspace.id, page.id),
      getPageReviewState(session.workspace.id, page.id),
      listImagesForPage(session.workspace.id, page.id),
      listPageFiles(session.workspace.id, page.id),
      listFileVersionsForPage(session.workspace.id, page.id),
      isWatching(session.workspace.id, { type: 'user', id: session.userId }, { kind: 'page', id: page.id }),
      resolveActors(session.workspace.id, [{ type: page.updatedByType, id: page.updatedById }]),
      countPagesBelow(page),
      listBacklinks(page, { spaceIds: session.spaceIds }),
    ]);
  const confirmedAt = confirmedSinceWritten(page);
  const confirmedBy =
    confirmedAt && page.confirmedById
      ? (await resolveActors(session.workspace.id, [{ type: 'user', id: page.confirmedById }]))({ type: 'user', id: page.confirmedById })
      : null;
  const editedBy = nameOf({ type: page.updatedByType, id: page.updatedById });

  // The body is rendered once the comments are known, so that a paragraph with
  // unresolved comments is marked in the HTML itself and looks the same before
  // and after the page hydrates.
  const openThreads = comments.threads.filter((thread) => thread.root.resolvedAt === null);
  const resolvedThreads = comments.threads.filter((thread) => thread.root.resolvedAt !== null);
  const threadsByBlock: Record<string, string[]> = {};
  for (const thread of openThreads) {
    if (thread.anchor.state !== 'current') continue;
    (threadsByBlock[String(thread.anchor.blockIndex)] ??= []).push(thread.root.id);
  }
  const trackers = readTrackers(session.workspace);
  const outline: Outline = { linkLabel: t('sectionLink'), entries: [] };
  const depth = sectionDepth(page.body);
  const sectionAuthors = await getSectionAuthors(session.workspace.id, page, depth);
  const nameSection = await resolveActors(session.workspace.id, [...sectionAuthors.values()]);
  const when = await getWhen();
  const tc = await getTranslations('common');
  const bylines = new Map(
    [...sectionAuthors].map(([line, author]) => {
      const name = nameSection(author).label;
      return [
        line,
        {
          type: author.type,
          mark: author.type === 'agent' ? tc('agentMark') : initials(name),
          ...(author.type === 'agent' ? { spoken: tc('agentWord') } : {}),
          text: `${name}, ${when(author.at, { dayOnly: true })}`,
        },
      ];
    }),
  );
  const html = await renderMarkdown(
    page.body,
    await renderLabels(),
    {
      startLines: paragraphsOf(page.body).map((block) => block.startLine),
      openThreads: new Map(
        Object.entries(threadsByBlock).map(([index, ids]) => [Number(index), ids.length]),
      ),
    },
    issueLinker(trackers),
    await mentionLinker(session.workspace.id),
    outline,
    { depth, bylines },
    await goneLinks(session.workspace.id, session.spaceIds, page.body),
  );
  // Two headings are read at a glance; from three on it helps to see them listed.
  const hasOutline = outline.entries.length >= 3;
  // The issues this page mentions, with their state where the tracker can be read.
  const issueKeys = findIssueKeys(page.body, trackers);
  const issueSummaries = issueKeys.length > 0 ? await getIssueSummaries(session.workspace, issueKeys) : new Map();
  const ttr = await getTranslations('trackers');

  const ta = await getTranslations('anchors');
  const ti = await getTranslations('pageImages');
  const tf = await getTranslations('pageFiles');
  const tfiles = await getTranslations('files');
  const tw = await getTranslations('watch');
  const fileItems: FilesPanelItem[] = pageFiles.map((file) => ({
    fileId: file.id,
    name: file.name,
    url: fileHref(page.id, file.name),
    latestVersion: file.latestVersion,
    versions: pageFileVersions
      .filter((version) => version.fileId === file.id)
      .map((version) => ({
        version: version.version,
        url: fileVersionHref(file.id, version.version),
        caption: tf('caption', {
          size: readableSize(version.byteSize, format, tfiles),
          who: version.createdByLabel,
          date: formatDateTime(format, version.createdAt) ?? '—',
        }),
        note: version.note,
        restoredFrom: version.restoredFrom,
      })),
  }));
  const imagesInText = new Set(referencedImageIds(page.body));
  const tdis = await getTranslations('discussions');
  const trev = await getTranslations('reviews');
  const repository = readRepositorySettings(space.settings);

  const anchorItems: AnchorPanelItem[] = pageAnchors.map((anchor) => ({
    anchorId: anchor.id,
    state: anchor.state,
    kind: anchor.kind,
    qualifiedName: anchor.qualifiedName,
    fileHint: anchor.fileHint,
    sectionId: anchor.sectionId,
    fallback: anchor.fallback,
    lineStart: anchor.lineStart,
    lineEnd: anchor.lineEnd,
    detailLabel: describeAnchorDetail(anchor, ta),
    lastCheckedLabel: anchor.lastCheckedAt
      ? ta('lastChecked', { at: formatDateTime(format, anchor.lastCheckedAt) ?? '' })
      : null,
  }));

  const anchorLabels: AnchorPanelLabels = {
    heading: ta('heading'),
    empty: ta('empty'),
    noRepository: ta('noRepository'),
    checkNow: ta('checkNow'),
    confirm: ta('confirm'),
    remove: ta('remove'),
    addHeading: ta('addHeading'),
    fileLabel: ta('fileLabel'),
    fileHint: ta('fileHint'),
    targetLabel: ta('targetLabel'),
    targetHint: ta('targetHint'),
    sectionLabel: ta('sectionLabel'),
    sectionHint: ta('sectionHint'),
    add: ta('add'),
    wholePage: ta('wholePage'),
    sectionPrefix: ta('sectionPrefix'),
    fallbackLabel: ta('fallbackLabel'),
    fallbackShare: ta('fallbackShareLabel', { percent: 0 }),
    lastChecked: ta('lastChecked', { at: '' }),
    errorGeneric: ta('errorGeneric'),
    states: {
      fresh: ta('stateFresh'),
      stale: ta('stateStale'),
      'moved-renamed': ta('stateMovedRenamed'),
      lost: ta('stateLost'),
    },
  };

  // A page-level claim outranks a section claim in the header: it is the
  // stronger statement about who may write to this page right now.
  // Nobody is told that they themselves are editing: right after a save their own
  // session is still closing.
  const others = activeClaims.filter(
    (entry) => !(isLiveSession(entry.holderLabel) && holderName(entry.holderLabel) === session.name),
  );
  const claim = others.find((entry) => entry.sectionId === null) ?? others[0] ?? null;

  const tableCount = markdownTables(page.body).length;

  // Everybody else who has this page open right now, and the agents whose last
  // request was about it.
  const live = await getLivePresence({ workspaceId: session.workspace.id, spaceIds: session.spaceIds });
  const tlive = await getTranslations('livePresence');
  // Whoever has the editor open now; the claim outlives them by its term.
  const editors = [...new Set(roomParticipants(page.id).flatMap((person) => (person.user_id === session.userId ? [] : [person.name])))];
  const here = [
    ...live.people
      .filter((person) => person.page?.id === page.id && person.userId !== session.userId)
      .map((person) =>
        tlive(person.mode === 'editing' ? 'personEditing' : 'personViewing', {
          name: person.automated ? `${person.name} (${tlive('automated')})` : person.name,
        }),
      ),
    ...live.agents.filter((agent) => agent.page?.id === page.id).map((agent) => tlive('agentHere', { name: agent.name })),
  ];

  const mayWrite = !space.archivedAt && canWriteSpace(session, space.id);
  // An archived page is read; what can be done with it is taking it out.
  const canChange = mayWrite && page.archivedAt === null;
  const [unsavedHere, draftAt] = canChange ? await Promise.all([hasUnsavedText(page), draftTypedAt(page)]) : [false, null];
  const canDelete = mayWrite && canDeleteInSpace(session, space.id);
  // What a deletion would break: with subpages, links to those count as well.
  const brokenByDelete = !canDelete ? [] : below === 0 ? backlinks : await listBacklinks(page, { spaceIds: session.spaceIds, subtree: true });
  const canComment = !space.archivedAt && page.archivedAt === null && canCommentSpace(session, space.id);

  const watch = (
    <WatchButton
      target={{ page_id: page.id }}
      watching={watchingPage}
      labels={{ watch: tw('watchPage'), unwatch: tw('unwatch'), hint: tw('hintPage'), error: tw('error') }}
    />
  );

  return (
    <article>
      <PresenceHeartbeat pageId={page.id} mode="viewing" />
      {restored && /^[1-9]\d{0,8}$/.test(restored) && Number(restored) < page.version ? (
        <Alert tone="success" className="mb-6">
          {trev('restored', { from: Number(restored), version: page.version })}
        </Alert>
      ) : null}
      <PageTop
        crumbsLabel={ts('breadcrumbLabel')}
        crumbs={[
          { label: space.name, href: spaceHref(space.key) },
          ...ancestors.map((ancestor) => ({ label: ancestor.title, href: spacePageHref(space.key, ancestor.id) })),
        ]}
        actions={
          <>
            {canChange ? (
              <Link href={spacePageEditHref(space.key, page.id)} className={buttonVariants({ size: 'sm' })}>
                {t('edit')}
              </Link>
            ) : null}
            <span className="max-sm:hidden">{watch}</span>
            <DetailsMenu className="relative">
              <summary
                aria-label={t('moreActions')}
                title={t('moreActions')}
                className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'w-10 list-none px-0 max-sm:w-11')}
              >
                <Icon name="more" className="size-5" />
              </summary>
              <div className={cn(menuPanel, 'right-0')}>
                <Link href={spacePageHistoryHref(space.key, page.id)} className={menuItem}>
                  {t('history')}
                </Link>
                {canChange ? (
                  <Link href={newSpacePageHref(space.key, page.id)} className={menuItem}>
                    {t('addChild')}
                  </Link>
                ) : null}
                {/* Prefilled with this page, so a question about it is attached
                    to it rather than to the space in general. */}
                {canComment ? (
                  <Link href={newSpaceDiscussionHref(space.key, page.id)} className={menuItem}>
                    {tdis('openAbout')}
                  </Link>
                ) : null}
                <CopyItem label={t('copyLink')} value={spacePageHref(space.key, page.id)} />
                <CopyItem label={t('copyPath')} value={page.path} />
                <div className={menuDivider} />
                <p className={menuHeading}>{t('exportHeading')}</p>
                <a className={menuItem} href={`/api/v1/export/${page.id}?format=md`}>
                  {t('exportMarkdown')}
                </a>
                <a className={menuItem} href={`/api/v1/export/${page.id}?format=html`}>
                  {t('exportHtml')}
                </a>
                {/* Offered only when there is a table to download. */}
                {tableCount > 0 ? (
                  <a className={menuItem} href={`/api/v1/export/${page.id}?format=xlsx`}>
                    {t('exportXlsx', { count: tableCount })}
                  </a>
                ) : null}
                {tableCount === 1 ? (
                  <a className={menuItem} href={`/api/v1/export/${page.id}?format=csv`}>
                    {t('exportCsv')}
                  </a>
                ) : null}
                {/* A move is a screen, not an action: it asks where to, and
                    says what changes, before anything happens. */}
                {mayWrite ? (
                  <>
                    <div className={menuDivider} />
                    {canChange ? (
                      <>
                        <Link href={spacePageMoveHref(space.key, page.id)} className={menuItem}>
                          {t('move')}
                        </Link>
                        <ConfirmPageButton pageId={page.id} version={page.version} title={page.title} menuClass={menuItem} />
                        <ArchivePageButton pageId={page.id} title={page.title} below={below} />
                      </>
                    ) : null}
                    {canDelete ? (
                      <DeletePageButton
                        pageId={page.id}
                        title={page.title}
                        below={below}
                        linkedFrom={brokenByDelete.map((link) => link.title)}
                      />
                    ) : null}
                  </>
                ) : null}
              </div>
            </DetailsMenu>
          </>
        }
      />
      <div className="thread">
        <header className="page-title relative pb-6 max-sm:pb-5">
          <span aria-hidden className={cn('knot', `knot-${page.updatedByType}`)} />
          <h1 className={titleSize(page.title)}>{page.title}</h1>
        </header>
        <div className="sec border-t-0 pt-0 before:hidden">
          <div className="grid content-start justify-items-start gap-2 text-sm text-muted-foreground">
            <Who type={page.updatedByType} id={page.updatedById} name={editedBy.label}>
              <When at={page.updatedAt} />
            </Who>
            {confirmedAt && confirmedBy ? (
              <p>
                {told('confirmed', { name: confirmedBy.label })} <When at={confirmedAt} />
              </p>
            ) : null}
            <p className="flex flex-wrap gap-x-4">
              <Link href={spacePageHistoryHref(space.key, page.id)} className="tlink py-1 text-foreground max-sm:py-2.5">
                {t('versionHistory', { version: page.version })}
              </Link>
              {openThreads.length > 0 ? (
                <a href="#comments" className="tlink py-1 text-foreground max-sm:py-2.5">
                  {t('commentCount', { count: openThreads.length })}
                </a>
              ) : null}
            </p>
            {linked ? (
              <p>
                {t(linked.kind === 'technical' ? 'linkedForAgents' : 'linkedForPeople')}{' '}
                <Link href={spacePageHref(space.key, linked.id)} className="tlink inline-block py-1 text-foreground max-sm:py-2.5">
                  {linked.title}
                </Link>
              </p>
            ) : (
              <p>{t(`kind_${page.kind}`)}</p>
            )}
            {here.length > 0 ? (
              <p>
                {tlive('hereNow')}: {here.join(', ')}
              </p>
            ) : null}
            {bylines.size > 0 ? (
              <p className="flex flex-wrap gap-x-4 gap-y-1">
                <span className="inline-flex items-center gap-2">
                  <span aria-hidden className="knot knot-user static size-3" />
                  {t('knotUser')}
                </span>
                <span className="inline-flex items-center gap-2">
                  <span aria-hidden className="knot knot-agent static size-3" />
                  {t('knotAgent')}
                </span>
              </p>
            ) : null}
            <div className="sm:hidden">{watch}</div>
          </div>
          <div className="grid min-w-0 content-start gap-5">
            {page.summary ? <p className="max-w-[44rem] text-xl leading-snug">{page.summary}</p> : null}
            {page.archivedAt ? (
              <div className="band">
                <p>{taway('pageArchived', { at: formatDateTime(format, page.archivedAt) ?? '—' })}</p>
                {mayWrite ? <PutAwayActions kind="page" id={page.id} title={page.title} from="archive" canRestore /> : null}
              </div>
            ) : null}
    
            {draftAt ? (
              <div className="band">
                <p>{t('draftBanner', { date: formatDateTime(format, draftAt) ?? '' })}</p>
                <Link href={spacePageEditHref(space.key, page.id)} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                  {t('draftBannerOpen')}
                </Link>
              </div>
            ) : null}
            {unsavedHere ? (
              <p className="flex flex-wrap gap-x-3 gap-y-1">
                {t('unsavedHere')}{' '}
                <Link href={spacePageEditHref(space.key, page.id)} className="tlink">
                  {t('unsavedOpen')}
                </Link>
              </p>
            ) : null}
            {/* Said above the text, not in the margin: a reader should know that
                what follows was changed by an agent and that nobody has read the
                change yet, before they rely on it. */}
            {review.pending ? (
              <div className="band">
                <p className="flex min-w-0 flex-[1_1_18rem] items-center gap-2.5">
                  <Mark type="agent" name="" />
                  <span>
                    {review.baselineVersion === 0
                      ? trev('bannerCreated')
                      : trev('bannerChanged', {
                          count: review.pendingRevisions.length,
                          version: review.baselineVersion,
                        })}
                  </span>
                </p>
                <Link href={spacePageChangesHref(space.key, page.id)} className="alink max-sm:py-2.5">
                  {trev('reviewLink')}
                </Link>
              </div>
            ) : null}
    
            {claim && isLiveSession(claim.holderLabel) && editors.length > 0 ? (
              <p className="band block font-semibold">{t('claimEditedBy', { count: editors.length, name: format.list(editors) })}</p>
            ) : claim && !isLiveSession(claim.holderLabel) ? (
              <p className="band block">
                <span className="font-semibold">
                  {t('claimHeldBy', {
                    name: holderName(claim.holderLabel),
                    since: formatDateTime(format, claim.createdAt) ?? '—',
                  })}
                </span>{' '}
                <span className="text-muted-foreground">
                  {claim.sectionId
                    ? t('claimSection', { section: claim.sectionId })
                    : t('claimWholePage')}
                  {'. '}
                  {t('claimExpires', { until: formatDateTime(format, claim.expiresAt) ?? '—' })}
                </span>
              </p>
            ) : null}
    
            {openDiscussions.length > 0 ? (
              <ul className="grid gap-1">
                {openDiscussions.map((discussion) => (
                  <li key={discussion.id}>
                    <Link
                      href={spaceDiscussionHref(space.key, discussion.id)}
                      className="tlink"
                    >
                      {tdis('openAboutThisPage', { title: discussion.title })}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}
    
            {notes.length > 0 ? (
              <ul className="grid gap-2">
                {notes.map((note) => (
                  <li
                    key={note.id}
                    className="border-l-2 border-foreground pl-4"
                  >
                    {/* A note is text somebody wrote while holding the page. It is
                        shown as their words, with their name on it, and is never
                        folded into the page body. */}
                    <p className="whitespace-pre-wrap">{note.text}</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {t('noteBy', {
                        name: note.authorLabel,
                        at: formatDateTime(format, note.createdAt) ?? '—',
                      })}
                    </p>
                  </li>
                ))}
              </ul>
            ) : null}
    
            {hasOutline ? <PageOutline entries={outline.entries} /> : null}
            {page.body.trim() === '' ? <p className="text-muted-foreground">{t('emptyBody')}</p> : null}
          </div>
        </div>
        {page.body.trim() === '' ? null : !canChange ? (
          <PageBody html={html} />
        ) : (
          <CommentableBody
            html={html}
            pageId={page.id}
            version={page.version}
            threadsByBlock={threadsByBlock}
          />
        )}
      </div>

      {issueKeys.length > 0 ? (
        <Section title={ttr('panelHeading', { count: issueKeys.length })}>
          <ul className="rows">
            {issueKeys.map((key) => {
              const issue = issueSummaries.get(key);
              const tracker = trackerForKey(trackers, key);
              return (
                <li key={key} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-b border-border py-2.5">
                  <a
                    href={issue?.url ?? (tracker ? issueUrl(tracker, key) : '#')}
                    rel="noopener noreferrer"
                    className={cn('tlink font-mono text-sm', issue?.resolved && 'line-through')}
                  >
                    {key}
                  </a>
                  {issue ? (
                    <>
                      <span className="min-w-0">{issue.summary}</span>
                      {issue.status ? (
                        <span className="text-sm font-semibold">
                          {issue.status}
                        </span>
                      ) : null}
                      <span className="text-sm text-muted-foreground">{issue.assignee ?? ttr('unassigned')}</span>
                    </>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </Section>
      ) : null}

      <BacklinksSection links={backlinks} spaceKey={space.key} />

      <FilesPanel
        pageId={page.id}
        files={fileItems}
        canUpload={filesEnabled() && canChange}
        canWrite={canChange}
        canDelete={canDelete}
        spaceKey={space.key}
      />

      <CommentsPanel
        pageId={page.id}
        version={page.version}
        open={openThreads}
        resolved={resolvedThreads}
        viewer={{ userId: session.userId, isAdmin: canManageSpace(session, space.id), canWrite: canComment }}
        canComment={canComment}
      />

      <AnchorPanel
        readOnly={!canChange}
        pageId={page.id}
        anchors={anchorItems}
        labels={anchorLabels}
        hasRepository={repository !== null}
        fallbackShareLabel={
          fallbackShare.total > 0
            ? ta('fallbackShareLabel', { percent: Math.round(fallbackShare.share * 100) })
            : null
        }
      />

      <ImagePanel
        readOnly={!canChange || !canDelete}
        images={pageImages.map((image) => ({
          imageId: image.id,
          url: imageHref(image.id),
          caption: ti('caption', {
            type: image.contentType.replace('image/', '').toUpperCase(),
            kilobytes: Math.max(1, Math.round(image.byteSize / 1024)),
            date: formatDateTime(format, image.createdAt) ?? '—',
          }),
          inUse: imagesInText.has(image.id),
        }))}
      />
    </article>
  );
}
