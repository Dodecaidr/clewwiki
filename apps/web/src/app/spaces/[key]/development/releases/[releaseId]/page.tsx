import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { PageBody } from '@/components/page-body';
import { PageHead } from '@/components/page-head';
import { buttonVariants } from '@/components/ui/button';
import { Alert } from '@/components/ui/card';
import { Section } from '@/components/ui/section';
import { Who } from '@/components/who';
import { listAuditEntries } from '@/lib/audit';
import { draftNotes } from '@/lib/development/notes';
import {
  buildOverview,
  countOpenProblems,
  getRelease,
  isMerged,
  lastSyncedAt,
  listReleases,
  listStreams,
  streamIssueKeys,
} from '@/lib/development/service';
import { loginHref } from '@/lib/login-href';
import { renderMarkdown } from '@/lib/pages/markdown';
import { renderLabels } from '@/lib/pages/render-labels';
import { readRepositorySettings } from '@/lib/repository';
import { resolveActors } from '@/lib/reviews/service';
import { canManageSpace, canWriteSpace } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';
import { spaceDevelopmentHref, spaceHref, spaceStreamHref } from '@/lib/spaces/urls';
import { findSpaceByKey } from '@/lib/spaces/visibility';
import { issueLinker, readTrackers } from '@/lib/trackers/settings';
import { cn } from '@/lib/utils';
import { getWhen } from '@/lib/when';

import {
  AddStreamForm,
  DecideReleaseForm,
  EditReleaseForm,
  ReleaseNotesForm,
  RemoveFromReleaseForm,
  ShipReleaseForm,
  ShipWithoutForm,
  SyncButton,
} from '../../forms';
import { dueLabel, MergedBar, ReleaseBadge, releaseStatus } from '../../release-status';
import { buildRows } from '../../rows';
import { StreamRow } from '../../stream-row';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('development');
  return { title: t('release') };
}

const EVENTS = ['created', 'updated', 'shipped', 'reopened', 'cancelled', 'restored'] as const;

/**
 * One release. While it is planned the page answers "can it go out", with what
 * is in the way first; once it is out, "what was in it", with the notes first.
 */
export default async function ReleasePage({ params }: { params: Promise<{ key: string; releaseId: string }> }) {
  const session = await getSessionContext();
  if (!session) redirect(await loginHref());
  const { key, releaseId } = await params;
  const space = await findSpaceByKey(session, key);
  if (!space || !/^[0-9a-f-]{36}$/i.test(releaseId)) notFound();
  const workspaceId = session.workspace.id;
  const release = await getRelease(workspaceId, releaseId);
  if (!release || release.spaceId !== space.id) notFound();

  const t = await getTranslations('development');
  const format = await getFormatter();
  const when = await getWhen();
  const [streams, releases, audit] = await Promise.all([
    listStreams(workspaceId, space.id),
    listReleases(workspaceId, space.id),
    listAuditEntries(workspaceId, { target: release.id, limit: 50 }),
  ]);
  const own = streams.filter((stream) => stream.releaseId === release.id && stream.state !== 'dropped');
  const missing = own.filter((stream) => !isMerged(stream));
  const merged = own.filter(isMerged);
  const problems = await countOpenProblems(workspaceId, own.map((stream) => stream.id));
  const openProblems = [...problems.values()].reduce((sum, count) => sum + count, 0);
  const { rows, labels } = await buildRows(session.workspace, space.key, own, [], problems);

  const status = releaseStatus(release, own.length, missing.length);
  const planned = release.state === 'planned' && release.cancelledAt === null;
  const writer = canWriteSpace(session, space.id) && space.archivedAt === null;
  const manager = canManageSpace(session, space.id) && space.archivedAt === null;
  const due = await dueLabel(release.dueOn);
  const synced = lastSyncedAt(streams);
  const hasRepository = readRepositorySettings(space.settings) !== null;
  const overview = buildOverview(streams, releases);
  const others = releases
    .filter((other) => other.state === 'planned' && other.cancelledAt === null && other.id !== release.id)
    .map((other) => ({ id: other.id, name: other.name }));

  const items = release.shippedItems;
  const left = items?.filter((item) => !item.included) ?? [];
  const wentOut = items?.filter((item) => item.included) ?? [];
  const wentOutIds = new Set(wentOut.map((item) => item.stream_id));
  const known = new Set(streams.map((stream) => stream.id));
  const forNotes = (items === null ? merged : streams.filter((stream) => wentOutIds.has(stream.id))).map((stream) => ({
    ...stream,
    issueKeys: streamIssueKeys(stream, session.workspace),
  }));
  const draft = draftNotes(release.notes, forNotes, { added: t('notesAdded'), fixed: t('notesFixed'), changed: t('notesChanged') });
  const notesHtml =
    release.notes === '' ? '' : await renderMarkdown(release.notes, await renderLabels(), undefined, issueLinker(readTrackers(session.workspace)));

  const events = audit.flatMap((entry) => {
    const kind = EVENTS.find((name) => entry.action === `release.${name}`);
    return kind ? [{ kind, entry }] : [];
  });
  const nameOf = await resolveActors(workspaceId, [
    ...events.map(({ entry }) => ({ type: entry.actorType, id: entry.actorId })),
    ...(release.shippedBy ? [{ type: 'user' as const, id: release.shippedBy }] : []),
  ]);

  const list = (which: typeof own, removable: boolean) => (
    <ul className="rows">
      {which.map((stream) => {
        const row = rows.get(stream.id);
        return row ? (
          <StreamRow
            key={stream.id}
            row={row}
            labels={labels}
            trailing={writer && removable ? <RemoveFromReleaseForm spaceKey={space.key} streamId={stream.id} /> : null}
          />
        ) : null;
      })}
    </ul>
  );

  const notes = (
    <Section title={t('notesHeading')} titleId="release-notes-title">
      {notesHtml ? <PageBody html={notesHtml} /> : <p className="text-muted-foreground">{t('noNotes')}</p>}
      {writer ? (
        <details className="mt-4">
          <summary className="tlink cursor-pointer text-sm">{t('editNotes')}</summary>
          <div className="mt-4">
            <ReleaseNotesForm key={release.notes} spaceKey={space.key} releaseId={release.id} notes={release.notes} draft={draft} />
          </div>
        </details>
      ) : null}
    </Section>
  );

  return (
    <div>
      <PageHead
        title={release.name}
        crumbsLabel={t('title')}
        crumbs={[
          { label: space.name, href: spaceHref(space.key) },
          { label: t('title'), href: spaceDevelopmentHref(space.key) },
          { label: release.name },
        ]}
        actions={
          planned && writer ? (
            <>
              {missing.length === 0 ? (
                <ShipReleaseForm spaceKey={space.key} releaseId={release.id} name={release.name} primary={own.length > 0} />
              ) : (
                <a href="#ship-without" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                  {t('shipWithoutHeading')}
                </a>
              )}
              {hasRepository ? <SyncButton spaceKey={space.key} /> : null}
            </>
          ) : null
        }
      >
        <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2">
          {release.state === 'shipped' && release.shippedAt ? (
            <span className="text-muted-foreground">
              {release.shippedBy
                ? t('shippedByOn', {
                    date: format.dateTime(release.shippedAt, { dateStyle: 'medium' }),
                    name: nameOf({ type: 'user', id: release.shippedBy }).label,
                  })
                : t('shippedOn', { date: format.dateTime(release.shippedAt, { dateStyle: 'medium' }) })}
            </span>
          ) : (
            <>
              <span className={cn(planned && due.late ? 'font-semibold text-destructive' : 'text-muted-foreground')}>{due.text}</span>
              {planned ? <MergedBar merged={merged.length} total={own.length} className="w-80 max-w-full" /> : null}
              <span>
                <ReleaseBadge status={status} />
                {planned && own.length > 0 ? (
                  <strong className="font-semibold">: {t('progress', { merged: merged.length, total: own.length })}</strong>
                ) : null}
              </span>
            </>
          )}
        </div>
        {planned && writer && missing.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">{t('shipNote')}</p> : null}
        {planned && hasRepository ? (
          <p className="mt-3 text-sm text-muted-foreground">
            {synced ? t('syncedAgo', { when: format.relativeTime(synced, new Date()) }) : t('neverSynced')}
          </p>
        ) : null}
      </PageHead>

      {planned ? (
        <>
          {own.length > 0 ? (
            <Section
              title={t('blockersHeading', { count: missing.length })}
              titleId="release-blockers"
              note={openProblems > 0 ? <p>{t('blockersProblems', { count: openProblems })}</p> : null}
            >
              {missing.length === 0 ? <p className="text-muted-foreground">{t('blockersNone')}</p> : list(missing, true)}
            </Section>
          ) : null}

          <Section title={t('includedHeading', { count: merged.length })} titleId="release-included">
            {merged.length === 0 ? <p className="text-muted-foreground">{t('nothingHere')}</p> : list(merged, true)}
            {writer ? (
              <div className="mt-6">
                <AddStreamForm
                  spaceKey={space.key}
                  releaseId={release.id}
                  streams={[...overview.mergedUnreleased, ...overview.unplanned].map((stream) => ({
                    id: stream.id,
                    title: stream.title,
                    merged: isMerged(stream),
                  }))}
                />
              </div>
            ) : null}
          </Section>
          {notes}
        </>
      ) : null}

      {release.state === 'shipped' ? (
        <>
          {left.length > 0 ? (
            <Alert tone="info" className="mb-8">
              {t('shippedWithout', { titles: left.map((item) => item.title).join(', ') })}
              {release.shipReason ? ` ${t('shippedWhy', { reason: release.shipReason })}` : ''}
            </Alert>
          ) : null}
          {notes}
          <Section
            title={t('shippedItemsHeading', { count: items === null ? own.length : wentOut.length })}
            titleId="release-shipped"
            note={<p>{t(items === null ? 'shippedRebuilt' : 'shippedAsItWas')}</p>}
          >
            {items === null ? (
              list(own, false)
            ) : wentOut.length === 0 ? (
              <p className="text-muted-foreground">{t('nothingHere')}</p>
            ) : (
              <ul className="rows">
                {wentOut.map((item) => (
                  <li key={item.stream_id} className="row">
                    <div className="grid min-w-0 gap-1">
                      {known.has(item.stream_id) ? (
                        <Link href={spaceStreamHref(space.key, item.stream_id)} className="row-title cover">
                          {item.title}
                        </Link>
                      ) : (
                        <span className="row-title">{item.title}</span>
                      )}
                      <span className="font-mono text-sm text-muted-foreground [overflow-wrap:anywhere]">
                        {[item.branch === item.title ? null : item.branch, item.commit?.slice(0, 8), ...item.issue_keys].filter(Boolean).join(', ')}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </>
      ) : null}

      {events.length > 0 ? (
        <Section title={t('historyHeading')} titleId="release-history">
          <ul className="rows">
            {events.map(({ kind, entry }) => (
              <li key={entry.id} className="row">
                <div className="grid min-w-0 gap-1">
                  <span className="row-title first-letter:uppercase">{t(`event_${kind}`)}</span>
                  {typeof entry.metadata?.reason === 'string' ? (
                    <span className="text-sm text-muted-foreground">{t('shippedWhy', { reason: entry.metadata.reason })}</span>
                  ) : null}
                </div>
                <span className="shrink-0 text-sm text-muted-foreground">
                  <Who type={entry.actorType} id={entry.actorId} name={nameOf({ type: entry.actorType, id: entry.actorId }).label}>
                    {when(entry.createdAt)}
                  </Who>
                </span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {writer && planned ? (
        <>
          {missing.length > 0 ? (
            <Section id="ship-without" title={t('shipWithoutHeading')} titleId="ship-without-title" note={<p>{t('shipNote')}</p>} className="scroll-mt-20">
              <ShipWithoutForm spaceKey={space.key} releaseId={release.id} missing={missing.map((stream) => stream.title)} releases={others} />
            </Section>
          ) : null}
          <Section title={t('editRelease')} titleId="release-edit">
            <EditReleaseForm spaceKey={space.key} release={{ id: release.id, name: release.name, dueOn: release.dueOn }} />
          </Section>
        </>
      ) : null}

      {manager && release.cancelledAt !== null ? (
        <Section title={t('restore')} titleId="release-decide">
          <DecideReleaseForm spaceKey={space.key} releaseId={release.id} decision="restore" />
        </Section>
      ) : manager ? (
        <Section title={t(planned ? 'cancelHeading' : 'reopenHeading')} titleId="release-decide">
          <DecideReleaseForm spaceKey={space.key} releaseId={release.id} decision={planned ? 'cancel' : 'reopen'} />
        </Section>
      ) : null}
    </div>
  );
}
