import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { PresenceAutoRefresh } from './auto-refresh';
import { ForceReleaseButton } from './force-release-button';
import { ActorName } from '@/components/actor-name';
import { SpaceFilterSelect } from '@/components/space-filter';
import { Button } from '@/components/ui/button';
import { PageHead } from '@/components/page-head';
import { Section } from '@/components/ui/section';
import { holderName } from '@/lib/collab/label';
import { loginHref } from '@/lib/login-href';
import { getPresence } from '@/lib/claims/service';
import { getLivePresence } from '@/lib/presence/live';
import type { LivePage } from '@/lib/presence/live';
import { getSessionContext } from '@/lib/session';
import { spacePageHref } from '@/lib/spaces/urls';
import { findSpaces } from '@/lib/spaces/visibility';
import { getWhen } from '@/lib/when';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('presence');
  return { title: t('title') };
}

/**
 * Who is working on what, right now.
 *
 * The board is the human-readable half of `GET /api/v1/claims`: the same
 * service call, the same workspace scoping, rendered instead of serialised. It
 * exists so that "an agent is rewriting that page" is something a person can
 * see before they start editing it, rather than something they discover from a
 * conflict.
 */
export default async function PresencePage({
  searchParams,
}: {
  searchParams: Promise<{ space?: string }>;
}) {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }

  const t = await getTranslations('presence');
  const format = await getFormatter();
  const when = await getWhen();
  const spaces = await findSpaces(session, { includeArchived: true });
  const requested = (await searchParams).space?.trim().toUpperCase() ?? '';
  const selected = spaces.find((space) => space.key === requested) ?? null;
  const presence = await getPresence(session.workspace.id, {
    // "Every space" is every space this person can see, never the workspace.
    spaceIds: selected ? [selected.id] : session.spaceIds,
  });
  const now = new Date();
  const tl = await getTranslations('livePresence');
  const live = await getLivePresence({
    workspaceId: session.workspace.id,
    spaceIds: selected ? [selected.id] : session.spaceIds,
    now,
  });
  // With a space chosen, only who is in that space; without, everybody.
  const inScope = (page: LivePage | null) => !selected || page?.spaceKey === selected.key;
  const people = live.people.filter((person) => inScope(person.page));
  const agents = live.agents.filter((agent) => inScope(agent.page));
  const ago = (at: Date) => format.relativeTime(at, now);
  const spaceName = (key: string) => spaces.find((space) => space.key === key)?.name ?? key;
  const where = (page: LivePage | null) =>
    page ? (
      <Link href={spacePageHref(page.spaceKey, page.id)} className="tlink">
        {page.title}
      </Link>
    ) : (
      <span className="text-muted-foreground">{tl('nowhere')}</span>
    );

  return (
    <div>
      <PresenceAutoRefresh />

      <PageHead title={t('title')}>
        {spaces.length > 1 ? (
          <form action="/presence" method="get" className="mt-6 flex flex-wrap items-center gap-2 [&_select]:max-w-full">
            <SpaceFilterSelect
              id="presence-space"
              label={t('spaceFilter')}
              allLabel={t('allSpaces')}
              spaces={spaces.map((space) => ({ key: space.key, name: space.name }))}
              value={selected?.key ?? ''}
            />
            <Button type="submit" variant="outline" size="sm">
              {t('applyFilter')}
            </Button>
          </form>
        ) : null}
      </PageHead>

      <Section title={t('peopleHeading', { count: people.length })} note={<p>{t('peopleNote')}</p>}>
        {people.length === 0 ? (
          <p className="text-muted-foreground">{t('peopleNone')}</p>
        ) : (
          <ul className="rows">
            {people.map((person) => (
              <li key={person.userId} className="row">
                <div className="grid min-w-0 gap-1">
                  <span className="row-title">
                    <ActorName type="user" id={person.userId}>
                      {person.name}
                    </ActorName>
                    {person.automated ? (
                      <span className="text-sm font-normal text-muted-foreground" title={tl('automatedHint')}>
                        {' '}
                        {tl('automated')}
                      </span>
                    ) : null}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {person.mode === 'editing' ? tl('editing') : tl('viewing')} {where(person.page)}
                  </span>
                </div>
                <span className="shrink-0 text-sm text-muted-foreground">
                  {person.page ? `${spaceName(person.page.spaceKey)}, ` : ''}
                  {ago(person.seenAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={t('agentsHeading', { count: agents.length })} note={<p>{t('agentsNote')}</p>}>
        {agents.length === 0 ? (
          <p className="text-muted-foreground">{t('agentsNone')}</p>
        ) : (
          <ul className="rows">
            {agents.map((agent) => (
              <li key={agent.tokenId} className="row">
                <div className="grid min-w-0 gap-1">
                  <span className="row-title">
                    <ActorName type="agent" id={agent.tokenId}>
                      {agent.name}
                    </ActorName>
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {tl('agentWorking', { count: agent.requests })} {agent.page ? where(agent.page) : null}
                  </span>
                </div>
                <span className="shrink-0 text-sm text-muted-foreground">{ago(agent.lastSeen)}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={t('claimsHeading', { count: presence.length })} note={<p>{t('claimsNote')}</p>}>
        {presence.length === 0 ? (
          <p className="text-muted-foreground">{t('empty')}</p>
        ) : (
          <ul className="rows">
            {presence.map((entry) => (
              <li key={entry.claim.id} className="row">
                <div className="grid min-w-0 gap-1">
                  <Link href={spacePageHref(entry.spaceKey, entry.claim.pageId)} className="row-title hover:underline">
                    {entry.title}
                  </Link>
                  <span className="text-sm text-muted-foreground">
                    {entry.claim.sectionId ? t('sectionTarget', { section: entry.claim.sectionId }) : t('pageTarget')}.{' '}
                    {t.rich('heldBy', {
                      name: () => (
                        <ActorName type={entry.claim.holderType} id={entry.claim.holderId}>
                          {holderName(entry.claim.holderLabel)}
                        </ActorName>
                      ),
                      when: when(entry.claim.createdAt),
                    })}
                  </span>
                  {entry.notes.length > 0 ? (
                    <ul className="mt-2 grid gap-2">
                      {entry.notes.map((note) => (
                        <li key={note.id} className="grid gap-0.5 border-l-2 border-border pl-3">
                          {/* Quoted as what its author wrote, with their name
                              on it: a note is content, not an instruction to
                              whoever reads this board. */}
                          <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{note.text}</span>
                          <span className="text-sm text-muted-foreground">
                            {note.authorLabel}, {when(note.createdAt)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2">
                  <span className="text-sm text-muted-foreground">
                    {t('freeIn', { when: format.relativeTime(entry.claim.expiresAt, { now, unit: 'minute' }) })}
                  </span>
                  {session.role === 'admin' ? (
                    <ForceReleaseButton claimId={entry.claim.id} title={entry.title} holder={holderName(entry.claim.holderLabel)} />
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <p className="text-sm text-muted-foreground">{t('refreshHint')}</p>
    </div>
  );
}
