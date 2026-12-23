import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { PageBody } from '@/components/page-body';
import { Alert, Card, CardBody, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import { spaceDevelopmentHref, spaceStreamHref } from '@/lib/spaces/urls';
import { findSpaceByKey } from '@/lib/spaces/visibility';
import { issueLinker, readTrackers } from '@/lib/trackers/settings';
import { cn, formatDateTime } from '@/lib/utils';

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
const PANEL = 'rounded-(--radius-base) border border-border px-4 py-3 text-sm';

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
    <ul className="grid gap-2">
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
    <Card key="notes">
      <CardHeader>
        <CardTitle>{t('notesHeading')}</CardTitle>
      </CardHeader>
      <CardBody className="grid gap-4">
        {notesHtml ? <PageBody html={notesHtml} /> : <p className="text-sm text-muted-foreground">{t('noNotes')}</p>}
        {writer ? (
          <details className="text-sm">
            <summary className="cursor-pointer font-medium">{t('editNotes')}</summary>
            <div className="mt-3">
              <ReleaseNotesForm key={release.notes} spaceKey={space.key} releaseId={release.id} notes={release.notes} draft={draft} />
            </div>
          </details>
        ) : null}
      </CardBody>
    </Card>
  );

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <Link href={spaceDevelopmentHref(space.key)} className="text-xs text-muted-foreground hover:underline">
          ← {t('tabReleases')}
        </Link>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="break-words text-2xl font-semibold tracking-tight">{release.name}</h1>
          <ReleaseBadge status={status} />
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {release.state === 'shipped' && release.shippedAt ? (
            <span>
              {release.shippedBy
                ? t('shippedByOn', {
                    date: format.dateTime(release.shippedAt, { dateStyle: 'medium' }),
                    name: nameOf({ type: 'user', id: release.shippedBy }).label,
                  })
                : t('shippedOn', { date: format.dateTime(release.shippedAt, { dateStyle: 'medium' }) })}
            </span>
          ) : (
            <span className={cn(planned && due.late && 'text-destructive')}>{due.text}</span>
          )}
          {planned && own.length > 0 ? (
            <MergedBar merged={merged.length} total={own.length} label={t('progress', { merged: merged.length, total: own.length })} />
          ) : null}
          {planned && hasRepository ? (
            <span>{synced ? t('syncedAgo', { when: format.relativeTime(synced, new Date()) }) : t('neverSynced')}</span>
          ) : null}
        </div>
      </div>

      {planned ? (
        <>
          {writer ? (
            <div className="grid gap-2">
              <div className="flex flex-wrap items-start gap-2">
                {missing.length === 0 ? <ShipReleaseForm spaceKey={space.key} releaseId={release.id} name={release.name} primary={own.length > 0} /> : null}
                {hasRepository ? <SyncButton spaceKey={space.key} /> : null}
              </div>
              {missing.length === 0 ? <p className="text-xs text-muted-foreground">{t('shipNote')}</p> : null}
            </div>
          ) : null}

          {own.length > 0 ? (
            <Card className={missing.length > 0 ? 'border-warning' : undefined}>
              <CardHeader>
                <CardTitle>{t('blockersHeading', { count: missing.length })}</CardTitle>
                {openProblems > 0 ? <CardDescription>{t('blockersProblems', { count: openProblems })}</CardDescription> : null}
              </CardHeader>
              <CardBody>
                {missing.length === 0 ? <p className="text-sm text-muted-foreground">{t('blockersNone')}</p> : list(missing, true)}
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>{t('includedHeading', { count: merged.length })}</CardTitle>
            </CardHeader>
            <CardBody className="grid gap-4">
              {merged.length === 0 ? <p className="text-sm text-muted-foreground">{t('nothingHere')}</p> : list(merged, true)}
              {writer ? (
                <AddStreamForm
                  spaceKey={space.key}
                  releaseId={release.id}
                  streams={[...overview.mergedUnreleased, ...overview.unplanned].map((stream) => ({
                    id: stream.id,
                    title: stream.title,
                    merged: isMerged(stream),
                  }))}
                />
              ) : null}
            </CardBody>
          </Card>
          {notes}
        </>
      ) : null}

      {release.state === 'shipped' ? (
        <>
          {left.length > 0 ? (
            <Alert tone="info">
              {t('shippedWithout', { titles: left.map((item) => item.title).join(', ') })}
              {release.shipReason ? ` ${t('shippedWhy', { reason: release.shipReason })}` : ''}
            </Alert>
          ) : null}
          {notes}
          <Card>
            <CardHeader>
              <CardTitle>{t('shippedItemsHeading', { count: items === null ? own.length : wentOut.length })}</CardTitle>
              <CardDescription>{t(items === null ? 'shippedRebuilt' : 'shippedAsItWas')}</CardDescription>
            </CardHeader>
            <CardBody>
              {items === null ? (
                list(own, false)
              ) : wentOut.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('nothingHere')}</p>
              ) : (
                <ul className="grid gap-2 text-sm">
                  {wentOut.map((item) => (
                    <li key={item.stream_id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                      {known.has(item.stream_id) ? (
                        <Link href={spaceStreamHref(space.key, item.stream_id)} className="break-all font-medium hover:underline">
                          {item.title}
                        </Link>
                      ) : (
                        <span className="break-all font-medium">{item.title}</span>
                      )}
                      <span className="break-all font-mono text-xs text-muted-foreground">
                        {[item.branch === item.title ? null : item.branch, item.commit?.slice(0, 8), ...item.issue_keys].filter(Boolean).join(' · ')}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        </>
      ) : null}

      {events.length > 0 ? (
        <details className={PANEL}>
          <summary className="cursor-pointer font-medium">{t('historyHeading')}</summary>
          <ul className="mt-3 grid gap-1.5">
            {events.map(({ kind, entry }) => (
              <li key={entry.id} className="flex flex-wrap gap-x-2">
                <span className="text-muted-foreground">{formatDateTime(format, entry.createdAt)}</span>
                <span>
                  {nameOf({ type: entry.actorType, id: entry.actorId }).label}: {t(`event_${kind}`)}
                  {typeof entry.metadata?.reason === 'string' ? `. ${t('shippedWhy', { reason: entry.metadata.reason })}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {writer && planned ? (
        <>
          <details className={PANEL}>
            <summary className="cursor-pointer font-medium">{t('editRelease')}</summary>
            <div className="mt-3">
              <EditReleaseForm spaceKey={space.key} release={{ id: release.id, name: release.name, dueOn: release.dueOn }} />
            </div>
          </details>
          {missing.length > 0 ? (
            <details className={PANEL}>
              <summary className="cursor-pointer font-medium">{t('shipWithoutHeading')}</summary>
              <div className="mt-3">
                <ShipWithoutForm spaceKey={space.key} releaseId={release.id} missing={missing.map((stream) => stream.title)} releases={others} />
              </div>
            </details>
          ) : null}
        </>
      ) : null}

      {manager && release.cancelledAt !== null ? (
        <DecideReleaseForm spaceKey={space.key} releaseId={release.id} decision="restore" />
      ) : manager ? (
        <details className={PANEL}>
          <summary className="cursor-pointer font-medium">{t(planned ? 'cancelHeading' : 'reopenHeading')}</summary>
          <div className="mt-3">
            <DecideReleaseForm spaceKey={space.key} releaseId={release.id} decision={planned ? 'cancel' : 'reopen'} />
          </div>
        </details>
      ) : null}
    </div>
  );
}
