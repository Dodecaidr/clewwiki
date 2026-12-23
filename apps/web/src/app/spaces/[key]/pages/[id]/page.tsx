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
import { DeletePageButton } from './delete-button';
import { mentionLinker } from '@/lib/mentions/service';
import { Breadcrumbs } from '@/components/breadcrumbs';
import { PageOutline } from '@/components/page-outline';
import { PageBody } from '@/components/page-body';
import { PutAwayActions } from '@/components/put-away-actions';
import { buttonVariants } from '@/components/ui/button';
import { Alert } from '@/components/ui/card';
import { CopyItem } from '@/components/copy-item';
import { DetailsMenu } from '@/components/ui/details-menu';
import { menuDivider, menuHeading, menuItem, menuPanel } from '@/components/ui/menu';
import { WatchButton } from '@/components/watch-button';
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
import { getActiveClaimsForPage, getActiveNotesForPage } from '@/lib/claims/service';
import { listOpenDiscussionsForPage } from '@/lib/discussions/service';
import { renderMarkdown } from '@/lib/pages/markdown';
import type { Outline } from '@/lib/pages/markdown';
import { renderLabels } from '@/lib/pages/render-labels';
import { getAncestors } from '@/lib/pages/service';
import { getPageReviewState, resolveActors } from '@/lib/reviews/service';
import { listPageComments } from '@/lib/comments/service';
import { splitParagraphs } from '@clewwiki/content/paragraphs';
import { ActorName } from '@/components/actor-name';
import { CommentableBody } from '@/components/commentable-body';
import { CommentsPanel } from '@/components/comments-panel';
import { readRepositorySettings } from '@/lib/repository/settings';
import { canCommentSpace, canDeleteInSpace, canManageSpace, canWriteSpace } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';
import { getLivePresence } from '@/lib/presence/live';
import { getIssueSummaries } from '@/lib/trackers/service';
import { findIssueKeys, issueLinker, issueUrl, readTrackers, trackerForKey } from '@/lib/trackers/settings';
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
    ]);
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
  const html = await renderMarkdown(
    page.body,
    await renderLabels(),
    {
      startLines: splitParagraphs(page.body).map((block) => block.startLine),
      openThreads: new Map(
        Object.entries(threadsByBlock).map(([index, ids]) => [Number(index), ids.length]),
      ),
    },
    issueLinker(trackers),
    await mentionLinker(session.workspace.id),
    outline,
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
  const claim = activeClaims.find((entry) => entry.sectionId === null) ?? activeClaims[0] ?? null;

  const tableCount = markdownTables(page.body).length;

  // Everybody else who has this page open right now, and the agents whose last
  // request was about it.
  const live = await getLivePresence({ workspaceId: session.workspace.id, spaceIds: session.spaceIds });
  const tlive = await getTranslations('livePresence');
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
  const canDelete = mayWrite && canDeleteInSpace(session, space.id);
  const canComment = !space.archivedAt && page.archivedAt === null && canCommentSpace(session, space.id);

  return (
    <article className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PresenceHeartbeat pageId={page.id} mode="viewing" />
      {restored && /^[1-9]\d{0,8}$/.test(restored) && Number(restored) < page.version ? (
        <Alert tone="success">{trev('restored', { from: Number(restored), version: page.version })}</Alert>
      ) : null}
      <header className="grid grid-cols-[minmax(0,1fr)] gap-3 border-b border-border pb-5">
        <Breadcrumbs
          label={ts('breadcrumbLabel')}
          items={[
            { label: space.name, href: spaceHref(space.key) },
            ...ancestors.map((ancestor) => ({
              label: ancestor.title,
              href: spacePageHref(space.key, ancestor.id),
            })),
            { label: page.title },
          ]}
        />
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="grid min-w-0 gap-1">
            <h1 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">{page.title}</h1>
            <p className="font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">{page.path}</p>
            {here.length > 0 ? (
              <p className="text-xs text-muted-foreground">
                <span className="mr-1 inline-block size-1.5 rounded-full bg-success align-middle" aria-hidden />
                {tlive('hereNow')}: {here.join(', ')}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canChange ? (
              <Link href={spacePageEditHref(space.key, page.id)} className={cn(buttonVariants({ size: 'sm' }), 'max-lg:h-10')}>
                {t('edit')}
              </Link>
            ) : null}
            {canChange ? (
              <Link
                href={newSpacePageHref(space.key, page.id)}
                className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'max-lg:h-10')}
              >
                <span aria-hidden>+</span>
                {t('addChild')}
              </Link>
            ) : null}
            <WatchButton
              target={{ page_id: page.id }}
              watching={watchingPage}
              labels={{ watch: tw('watchPage'), unwatch: tw('unwatch'), hint: tw('hintPage'), error: tw('error') }}
            />
            <DetailsMenu className="relative">
              <summary
                aria-label={t('moreActions')}
                title={t('moreActions')}
                className={cn(
                  buttonVariants({ variant: 'outline', size: 'sm' }),
                  'cursor-pointer list-none max-lg:h-10',
                )}
              >
                <span aria-hidden>⋯</span>
              </summary>
              <div className={cn(menuPanel, 'right-0 w-64 max-sm:left-0 max-sm:right-auto')}>
                <Link href={spacePageHistoryHref(space.key, page.id)} className={menuItem}>
                  {t('history')}
                </Link>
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
                        {canDelete ? (
                          <Link href={spacePageMoveHref(space.key, page.id)} className={menuItem}>
                            {t('move')}
                          </Link>
                        ) : null}
                        <ArchivePageButton pageId={page.id} />
                      </>
                    ) : null}
                    {canDelete ? (
                      <DeletePageButton pageId={page.id} label={t('delete')} confirm={t('deleteConfirm')} />
                    ) : null}
                  </>
                ) : null}
              </div>
            </DetailsMenu>
          </div>
        </div>

        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span>
            {t('updatedLabel')} {formatDateTime(format, page.updatedAt)}
          </span>
          <span aria-hidden>·</span>
          <ActorName type={page.updatedByType} id={page.updatedById}>
            {editedBy.label}
          </ActorName>
          <span aria-hidden>·</span>
          <Link
            href={spacePageHistoryHref(space.key, page.id)}
            className="underline underline-offset-2 hover:text-foreground"
          >
            {t('versionLabel')} {page.version}
          </Link>
          <span aria-hidden>·</span>
          <span>{t(`kind_${page.kind}`)}</span>
          {linked ? (
            <>
              <span aria-hidden>·</span>
              <span>
                {t('linkedLabel')}:{' '}
                <Link
                  href={spacePageHref(space.key, linked.id)}
                  className="font-medium text-foreground underline underline-offset-2"
                >
                  {linked.title}
                </Link>
              </span>
            </>
          ) : null}
        </p>

        {page.archivedAt ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-(--radius-base) border border-border bg-muted px-3 py-2 text-sm">
            <p>{taway('pageArchived', { at: formatDateTime(format, page.archivedAt) ?? '—' })}</p>
            {mayWrite ? <PutAwayActions kind="page" id={page.id} title={page.title} from="archive" canRestore /> : null}
          </div>
        ) : null}

        {/* Said above the text, not in the margin: a reader should know that
            what follows was changed by an agent and that nobody has read the
            change yet, before they rely on it. */}
        {review.pending ? (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-(--radius-base) border border-warning/60 bg-warning/10 px-3 py-2 text-xs">
            <span>
              {review.baselineVersion === 0
                ? trev('bannerCreated')
                : trev('bannerChanged', {
                    count: review.pendingRevisions.length,
                    version: review.baselineVersion,
                  })}
            </span>
            <Link
              href={spacePageChangesHref(space.key, page.id)}
              className="font-medium underline underline-offset-2"
            >
              {trev('reviewLink')}
            </Link>
          </p>
        ) : null}

        {claim ? (
          <p className="rounded-(--radius-base) border border-border bg-muted px-3 py-2 text-xs">
            <span className="font-medium">
              {t('claimHeldBy', {
                name: claim.holderLabel,
                since: formatDateTime(format, claim.createdAt) ?? '—',
              })}
            </span>{' '}
            <span className="text-muted-foreground">
              {claim.sectionId
                ? t('claimSection', { section: claim.sectionId })
                : t('claimWholePage')}
              {' · '}
              {t('claimExpires', { until: formatDateTime(format, claim.expiresAt) ?? '—' })}
            </span>
          </p>
        ) : null}

        {openDiscussions.length > 0 ? (
          <ul className="grid gap-1 text-xs">
            {openDiscussions.map((discussion) => (
              <li key={discussion.id}>
                <Link
                  href={spaceDiscussionHref(space.key, discussion.id)}
                  className="underline underline-offset-2 hover:text-foreground"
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
                className="rounded-(--radius-base) border border-border bg-card px-3 py-2 text-sm"
              >
                {/* A note is text somebody wrote while holding the page. It is
                    shown as their words, with their name on it, and is never
                    folded into the page body. */}
                <p className="whitespace-pre-wrap">{note.text}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {t('noteBy', {
                    name: note.authorLabel,
                    at: formatDateTime(format, note.createdAt) ?? '—',
                  })}
                </p>
              </li>
            ))}
          </ul>
        ) : null}

        {page.summary ? <p className="text-sm text-muted-foreground">{page.summary}</p> : null}
      </header>

      <div
        className={cn(
          'grid grid-cols-[minmax(0,1fr)] gap-6',
          hasOutline && 'xl:grid-cols-[minmax(0,1fr)_14rem] xl:gap-10',
        )}
      >
        {hasOutline ? <PageOutline entries={outline.entries} className="xl:order-last" /> : null}
        {page.body.trim() === '' ? (
          <p className="text-sm text-muted-foreground">{t('emptyBody')}</p>
        ) : !canChange ? (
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
        <section className="grid gap-2 rounded-(--radius-base) border border-border p-4 text-sm">
          <h2 className="font-semibold">{ttr('panelHeading', { count: issueKeys.length })}</h2>
          <ul className="grid gap-1">
            {issueKeys.map((key) => {
              const issue = issueSummaries.get(key);
              const tracker = trackerForKey(trackers, key);
              return (
                <li key={key} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <a
                    href={issue?.url ?? (tracker ? issueUrl(tracker, key) : '#')}
                    rel="noopener noreferrer"
                    className={cn('font-mono text-xs text-primary underline underline-offset-2', issue?.resolved && 'line-through')}
                  >
                    {key}
                  </a>
                  {issue ? (
                    <>
                      <span className="min-w-0">{issue.summary}</span>
                      {issue.status ? (
                        <span className="rounded-(--radius-base) border border-border px-1.5 text-xs text-muted-foreground">
                          {issue.status}
                        </span>
                      ) : null}
                      <span className="text-xs text-muted-foreground">{issue.assignee ?? ttr('unassigned')}</span>
                    </>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <FilesPanel
        pageId={page.id}
        files={fileItems}
        canUpload={filesEnabled() && canChange}
        canWrite={canChange}
        canDelete={canDelete}
        spaceKey={space.key}
        labels={{
          heading: tf('heading'),
          intro: tf('intro'),
          empty: tf('empty'),
          choose: tf('choose'),
          note: tf('note'),
          notePlaceholder: tf('notePlaceholder'),
          history: tf('history'),
          version: tf('version'),
          restoredFrom: tf('restoredFrom', { version: '{version}' }),
          restore: tf('restore'),
          restoreConfirm: tf('restoreConfirm', { version: '{version}' }),
          remove: tf('remove'),
          removeConfirm: tf('removeConfirm'),
          copyLink: tf('copyLink'),
          copied: tf('copied'),
          errorGeneric: tf('errorGeneric'),
        }}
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
        labels={{
          heading: ti('heading'),
          intro: ti('intro'),
          unused: ti('unused'),
          remove: ti('remove'),
          removeConfirm: ti('removeConfirm'),
          errorNotFound: ti('errorNotFound'),
          errorGeneric: ti('errorGeneric'),
        }}
      />
    </article>
  );
}
