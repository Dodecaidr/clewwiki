import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTimeZone, getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { PageHead } from '@/components/page-head';
import { MentionText } from '@/components/mentions/mention-text';
import { buttonVariants } from '@/components/ui/button';
import { Section } from '@/components/ui/section';
import { Mark } from '@/components/who';
import { loginHref } from '@/lib/login-href';
import {
  foldActivity,
  getPerson,
  listActivity,
  listCurrentWork,
  summariseTasks,
} from '@/lib/people/service';
import type { ActivityKind, ActivityLine, ActorKey, ActorType } from '@/lib/people/service';
import { personHref } from '@/lib/people/urls';
import { dayKey } from '@/lib/reviews/timeline';
import { getSessionContext } from '@/lib/session';
import {
  spaceDiscussionHref,
  spaceFileHref,
  spacePageChangesHref,
  spacePageHref,
  spacePageVersionHref,
} from '@/lib/spaces/urls';
import { issueUrl, readTrackers, trackerForKey } from '@/lib/trackers/settings';
import { cn } from '@/lib/utils';
import { getWhen } from '@/lib/when';

export const dynamic = 'force-dynamic';

type Props = {
  params: Promise<{ type: string; id: string }>;
  searchParams: Promise<{ who?: string; issue?: string; before?: string }>;
};

/** How far back the summary by issue looks, and how much of it is read at most. */
const TASK_DAYS = 90;
const TASK_ROWS = 1000;
const FEED_ROWS = 100;
const TEXT_LENGTH = 280;
const KINDS: ActivityKind[] = ['version', 'comment', 'message', 'review', 'file'];
const WHO = ['all', 'own', 'agents'] as const;
const link = 'tlink';

async function resolve({ params }: Props) {
  const session = await getSessionContext();
  if (!session) return { session: null, person: null };
  const { type, id } = await params;
  if (type !== 'user' && type !== 'agent') return { session, person: null };
  return { session, person: await getPerson(session.workspace.id, { type, id: decodeURIComponent(id) }) };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { person } = await resolve(props);
  return { title: person?.name ?? 'clewwiki' };
}

/** A person or an agent of the workspace: what they are editing, their work issue by issue, and all of it by day. */
export default async function PersonPage(props: Props) {
  const { session, person } = await resolve(props);
  if (!session) redirect(await loginHref());
  if (!person) notFound();

  const query = await props.searchParams;
  const t = await getTranslations('people');
  const tm = await getTranslations('members');
  const format = await getFormatter();
  const when = await getWhen();
  const timeZone = await getTimeZone();
  const now = new Date();

  const self: ActorKey = { type: person.type, id: person.id };
  const agents: ActorKey[] = person.agents.map((agent) => ({ type: 'agent' as ActorType, id: agent.id }));
  const who = agents.length === 0 ? 'own' : (WHO.find((value) => value === query.who) ?? 'all');
  const actors = who === 'own' ? [self] : who === 'agents' ? agents : [self, ...agents];
  const names = new Map(person.agents.map((agent) => [agent.id, agent.name]));

  const trackers = readTrackers(session.workspace);
  const issue = query.issue && /^[A-Za-z][A-Za-z0-9_]{0,19}-\d{1,9}$/.test(query.issue) ? query.issue.toUpperCase() : null;
  const asked = query.before ? new Date(query.before) : null;
  const before = asked && !Number.isNaN(asked.getTime()) ? asked : undefined;
  const scope = { workspace: session.workspace, actors, spaceIds: session.spaceIds };

  const [current, recent, page] = await Promise.all([
    listCurrentWork(session.workspace.id, actors, session.spaceIds, now),
    trackers.length === 0
      ? []
      : listActivity({ ...scope, since: new Date(now.getTime() - TASK_DAYS * 86_400_000), limit: TASK_ROWS }),
    issue ? [] : listActivity({ ...scope, before, limit: FEED_ROWS + 1 }),
  ]);
  const tasks = summariseTasks(recent);
  const shown = issue ? recent.filter((item) => item.issues.includes(issue)) : page.slice(0, FEED_ROWS);
  const lines = foldActivity(shown, (at) => dayKey(at, timeZone));
  const days = new Map<string, ActivityLine[]>();
  for (const line of lines) {
    const day = dayKey(line.at, timeZone);
    days.set(day, [...(days.get(day) ?? []), line]);
  }

  const base = personHref(person);
  const href = (change: { who?: string; issue?: string | null; before?: string | null }): string => {
    const next = new URLSearchParams();
    const nextWho = change.who ?? who;
    if (agents.length > 0 && nextWho !== 'all') next.set('who', nextWho);
    const nextIssue = change.issue === undefined ? issue : change.issue;
    if (nextIssue) next.set('issue', nextIssue);
    if (change.before) next.set('before', change.before);
    const text = next.toString();
    return text === '' ? base : `${base}?${text}`;
  };
  const oldest = page.length > FEED_ROWS ? page[FEED_ROWS - 1] : undefined;

  const targetOf = (line: ActivityLine): string => {
    if (line.discussionId !== null) return spaceDiscussionHref(line.space.key, line.discussionId);
    if (line.fileId !== null) return spaceFileHref(line.space.key, line.fileId);
    const pageId = line.pageId ?? '';
    if (line.kind === 'comment') return `${spacePageHref(line.space.key, pageId)}#comments`;
    if (line.kind === 'version' && line.version !== null) {
      return line.version - line.count < 1
        ? spacePageVersionHref(line.space.key, pageId, line.version)
        : spacePageChangesHref(line.space.key, pageId, { from: line.version - line.count, to: line.version });
    }
    return spacePageHref(line.space.key, pageId);
  };
  const saidOf = (line: ActivityLine): string => {
    if (line.kind === 'review') return t(line.decision === 'reverted' ? 'did_review_reverted' : 'did_review_accepted');
    if (line.kind === 'file') {
      return (line.version ?? 1) > 1 ? t('did_file', { version: line.version ?? 1 }) : t('did_file_new');
    }
    if (line.kind !== 'version') return t(`did_${line.kind}`);
    if (line.version !== null && line.version === line.count) return t('did_created');
    return line.count > 1 ? t('did_version_many', { count: line.count }) : t('did_version');
  };

  return (
    <div>
      <PageHead title={person.name}>
        <div className="mt-4 grid gap-2">
          <p className="flex items-start gap-x-2 text-muted-foreground">
            <Mark type={person.type} name={person.name} />
            <span>{[
              person.type === 'agent' ? t('kindAgent') : person.role ? (person.roleName ?? tm(`role_${person.role}`)) : t('kindPerson'),
              person.since
                ? t(person.type === 'agent' ? 'tokenSince' : 'memberSince', { at: format.dateTime(person.since, { dateStyle: 'medium' }) })
                : null,
              person.gone ? t(person.type === 'agent' ? 'goneAgent' : 'gonePerson') : null,
            ]
              .filter(Boolean)
              .join(', ')}</span>
          </p>
          {person.owner ? (
            <p>
              <Link href={personHref({ type: 'user', id: person.owner.id })} className={link}>
                {t('ownedBy', { name: person.owner.name })}
              </Link>
            </p>
          ) : null}
          {person.agents.length > 0 ? (
            <p className="flex flex-wrap gap-x-3 gap-y-1">
              <span className="text-muted-foreground">{t('agentsLabel')}</span>
              {person.agents.map((agent) => (
                <span key={agent.id}>
                  <Link href={personHref({ type: 'agent', id: agent.id })} className={link}>
                    {agent.name}
                  </Link>
                  {agent.gone ? <span className="text-sm text-muted-foreground"> ({t('agentGone')})</span> : null}
                </span>
              ))}
            </p>
          ) : null}
          {current.length > 0 ? (
            <p className="flex flex-wrap gap-x-3 gap-y-1">
              <span className="font-semibold">{t('now')}:</span>
              {current.map((work) => (
                <Link key={`${work.pageId}:${work.by.id}`} href={spacePageHref(work.spaceKey, work.pageId)} className={link}>
                  {work.title}
                </Link>
              ))}
            </p>
          ) : null}
        </div>
        {agents.length > 0 ? (
          <nav aria-label={t('whoLabel')} className="seg mt-6">
            {WHO.map((value) => (
              <Link key={value} href={href({ who: value })} aria-current={who === value ? 'true' : undefined}>
                {t(value === 'all' ? 'whoAll' : value === 'own' ? 'whoOwn' : 'whoAgents')}
              </Link>
            ))}
          </nav>
        ) : null}
      </PageHead>

      <Section
        title={t('tasks')}
        note={<p>{trackers.length === 0 ? t('noTrackers') : tasks.length === 0 ? t('tasksNone') : t('tasksIntro', { days: TASK_DAYS })}</p>}
      >
        <ul className="rows">
          {tasks.map((task) => {
            const tracker = trackerForKey(trackers, task.issue);
            return (
              <li key={task.issue} className="row">
                <div className="grid min-w-0 gap-1">
                  <Link
                    href={href({ issue: task.issue })}
                    aria-label={t('showIssue', { issue: task.issue })}
                    aria-current={issue === task.issue ? 'true' : undefined}
                    className="row-title font-mono hover:underline"
                  >
                    {task.issue}
                  </Link>
                  <span className="text-sm text-muted-foreground">
                    {KINDS.flatMap((kind) => {
                      const count = task.counts[kind];
                      return count ? [t(`count_${kind}`, { count })] : [];
                    }).join(', ')}
                  </span>
                </div>
                <span className="flex shrink-0 flex-wrap gap-x-3 text-sm text-muted-foreground">
                  {when(task.last)}
                  {tracker ? (
                    <a
                      href={issueUrl(tracker, task.issue)}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={t('openIssue', { issue: task.issue })}
                      className={link}
                    >
                      {tracker.name}
                    </a>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      </Section>

      <Section
        title={issue ? t('feedIssue', { issue }) : t('feed')}
        titleId="feed"
        note={
          issue ? (
            <Link href={href({ issue: null })} className={link}>
              {t('allIssues')}
            </Link>
          ) : before ? (
            <Link href={href({})} className={link}>
              {t('newest')}
            </Link>
          ) : null
        }
      >
        {lines.length === 0 ? <p className="text-muted-foreground">{t('feedNone')}</p> : null}
        {[...days].map(([day, items]) => (
          <div key={day} className="mb-6">
            <h3 className="text-sm font-semibold">
              {items[0] ? format.dateTime(items[0].at, { dateStyle: 'full' }) : day}
            </h3>
            <ul className="rows">
              {items.map((line) => {
                const agent = line.by.type === 'agent' && person.type === 'user' ? names.get(line.by.id) : undefined;
                const elsewhere = line.by.type === 'user' && line.by.id !== person.id;
                return (
                  <li key={`${line.kind}:${line.id}`} className="row sm:!block">
                    <p className="flex flex-wrap items-baseline gap-x-2">
                      <span className="text-muted-foreground">{saidOf(line)}</span>
                      <Link href={targetOf(line)} className="min-w-0 font-semibold [overflow-wrap:anywhere] hover:underline">
                        {line.title}
                      </Link>
                      {(line.added ?? 0) + (line.removed ?? 0) > 0 ? (
                        <span className="font-mono text-sm tabular-nums">
                          <span aria-hidden>
                            <span className="text-success">+{line.added}</span>{' '}
                            <span className="text-destructive">−{line.removed}</span>
                          </span>
                          <span className="sr-only">
                            {t('lines', { added: line.added ?? 0, removed: line.removed ?? 0 })}
                          </span>
                        </span>
                      ) : null}
                    </p>
                    {/* Shown as typed: somebody's words, not a piece of the interface. */}
                    {line.text ? (
                      <p className="line-clamp-3 whitespace-pre-line break-words text-sm">
                        <MentionText
                          text={line.text.length > TEXT_LENGTH ? `${line.text.slice(0, TEXT_LENGTH).trimEnd()}…` : line.text}
                        />
                      </p>
                    ) : null}
                    <p className="flex flex-wrap gap-x-2 text-sm text-muted-foreground">
                      <span>{format.dateTime(line.at, { timeStyle: 'short' })}</span>
                      <span className="font-mono">{line.space.key}</span>
                      {agent ? <span>{t('viaAgent', { name: agent })}</span> : null}
                      {elsewhere ? <span>{t('contributed')}</span> : null}
                      {line.issues.map((key) => (
                        <Link key={key} href={href({ issue: key })} className={cn(link, 'font-mono')}>
                          {key}
                        </Link>
                      ))}
                    </p>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {!issue && oldest ? (
          <Link
            href={href({ before: oldest.at.toISOString() })}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            {t('older')}
          </Link>
        ) : null}
      </Section>
    </div>
  );
}
