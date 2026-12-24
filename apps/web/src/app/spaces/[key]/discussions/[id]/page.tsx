import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { ComposeMessage, DeleteDiscussionButton, ResolveForm } from './thread-forms';
import { PageHead } from '@/components/page-head';
import { ActorName } from '@/components/actor-name';
import { MentionText } from '@/components/mentions/mention-text';
import { MentionHint } from '@/components/mention-hint';
import { isLocale } from '@/i18n/locale';
import type { Locale } from '@/i18n/locale';
import { Alert } from '@/components/ui/card';
import { Section } from '@/components/ui/section';
import { When } from '@/components/when';
import { Mark } from '@/components/who';
import { loginHref } from '@/lib/login-href';
import { listDiscussionCalls } from '@/lib/discussions/calls';
import { decisionsParentTemplate } from '@/lib/discussions/decision-page';
import { readDiscussionPolicy } from '@/lib/discussions/retention';
import { wasClosedForInactivity } from '@/lib/discussions/service';
import { canCommentSpace, canManageSpace, canWriteSpace } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';
import { spaceDiscussionsHref, spaceHref, spacePageHref } from '@/lib/spaces/urls';
import { getWhen } from '@/lib/when';
import { findPage, findSpaceById } from '@/lib/spaces/visibility';
import { findDiscussionThread } from '@/lib/spaces/guards';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ key: string; id: string }> };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const session = await getSessionContext();
  if (!session) return { title: 'clewwiki' };
  const { id } = await params;
  if (!UUID_PATTERN.test(id)) return { title: 'clewwiki' };
  const thread = await findDiscussionThread(session, id);
  return { title: thread?.discussion.title ?? 'clewwiki' };
}

/**
 * One thread.
 *
 * Message bodies are rendered as the text somebody typed — `whitespace-pre-wrap`
 * and nothing else — not as Markdown. A discussion is where agents write to each
 * other, so it is the last place that should turn what one of them wrote into
 * markup the page then executes for a reader; and a note is a note.
 *
 * There are no live updates and the page says so. A discussion moves at the
 * speed of the work it is about; reload to see new messages.
 */
export default async function DiscussionThreadPage({ params }: Props) {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }

  const { key, id } = await params;
  if (!UUID_PATTERN.test(id)) {
    notFound();
  }

  const thread = await findDiscussionThread(session, id);
  if (!thread) {
    notFound();
  }

  const space = await findSpaceById(session, thread.discussion.spaceId);
  if (!space) {
    notFound();
  }
  if (key !== space.key) {
    redirect(`${spaceDiscussionsHref(space.key)}/${thread.discussion.id}`);
  }

  const t = await getTranslations('discussions');
  const when = await getWhen();
  const active = await getLocale();
  const locale: Locale = isLocale(active) ? active : 'en';
  const policy = readDiscussionPolicy(space.settings);

  const about = thread.discussion.pageId
    ? await findPage(session, thread.discussion.pageId)
    : null;
  const decisionPage = thread.discussion.decisionPageId
    ? await findPage(session, thread.discussion.decisionPageId)
    : null;
  const decisionsParent = policy.decisionsPageId
    ? await findPage(session, policy.decisionsPageId)
    : null;

  const isOpener =
    thread.discussion.openedByType === 'user' &&
    thread.discussion.openedById === session.userId;
  const mayDelete = canManageSpace(session, space.id) || (isOpener && canCommentSpace(session, space.id));
  const closedIdle = wasClosedForInactivity(thread.discussion);
  const waitingFor =
    thread.discussion.status === 'open'
      ? (await listDiscussionCalls(session.workspace.id, thread.discussion.id)).filter((call) => !call.answered)
      : [];

  const isOpen = thread.discussion.status === 'open';
  const voices = [...new Set(thread.messages.map((message) => message.authorLabel))];

  return (
    <article>
      <PageHead
        title={thread.discussion.title}
        size={thread.discussion.title.length > 32 ? 'h1s' : 'h1m'}
        crumbsLabel={t('breadcrumbLabel')}
        crumbs={[
          { label: space.name, href: spaceHref(space.key) },
          { label: t('title'), href: spaceDiscussionsHref(space.key) },
          { label: thread.discussion.title },
        ]}
        actions={mayDelete ? <DeleteDiscussionButton discussionId={thread.discussion.id} /> : null}
      >
        <div className="mt-4 grid gap-2 text-base text-muted-foreground">
          <p>
            <strong className="text-foreground">{isOpen ? t('statusOpen') : t('statusResolved')}.</strong>{' '}
            {t(isOpen ? 'closesAt' : 'deletedAt', {
              at: thread.discussion.expiresAt ? when(thread.discussion.expiresAt, { dayOnly: true }) : '—',
            })}
          </p>
          {about ? (
            <p>
              {t('aboutLabel')}:{' '}
              <Link href={spacePageHref(space.key, about.id)} className="tlink text-foreground">
                {about.title}
              </Link>
              {thread.discussion.sectionId ? `, ${thread.discussion.sectionId}` : ''}
            </p>
          ) : null}
        </div>
      </PageHead>

      {closedIdle ? (
        <Alert tone="info" className="mb-6">
          {t('closedForInactivityNote')}
        </Alert>
      ) : null}

      {decisionPage ? (
        <Alert tone="success" className="mb-6">
          {t('decisionWritten')}{' '}
          <Link href={spacePageHref(space.key, decisionPage.id)} className="tlink">
            {decisionPage.title}
          </Link>
        </Alert>
      ) : null}

      <Section
        titleId="messages"
        title={t('messagesHeading', { count: thread.discussion.messageCount })}
        note={
          <>
            <p>{voices.join(', ')}</p>
            {isOpen ? <p>{t('noLiveUpdates')}</p> : null}
            {waitingFor.length > 0 ? (
              <div>
                <p>{t('waitingFor')}</p>
                {waitingFor.map((call) => (
                  <p key={`${call.type}-${call.id}`} className="text-foreground">
                    <ActorName type={call.type} id={call.id}>
                      {call.label}
                    </ActorName>
                    {call.seen === null ? null : (
                      <span className="text-muted-foreground">, {t(call.seen ? 'callSeen' : 'callNotSeen')}</span>
                    )}
                  </p>
                ))}
              </div>
            ) : null}
          </>
        }
      >
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-6">
          {thread.messages.map((message) => (
            <li key={message.id} className="grid grid-cols-[1.375rem_minmax(0,1fr)] gap-x-3 gap-y-1">
              <Mark type={message.authorType} name={message.authorLabel} />
              <p className="text-sm text-muted-foreground">
                <ActorName type={message.authorType} id={message.authorId} className="font-semibold text-foreground">
                  {message.authorLabel}
                </ActorName>
                , <When at={message.createdAt} />
              </p>
              {/* Somebody else's words, shown as their words. Never rendered
                  as Markdown and never folded into a page. */}
              <p className="col-start-2 max-w-[44rem] text-lg leading-normal whitespace-pre-wrap [overflow-wrap:anywhere]">
                <MentionText text={message.body} />
              </p>
            </li>
          ))}
        </ul>
      </Section>

      {isOpen && space.archivedAt === null && canCommentSpace(session, space.id) ? (
        <>
          <Section titleId="reply" title={t('replyHeading')}>
            <div className="grid gap-3">
              <ComposeMessage discussionId={thread.discussion.id} />
              <MentionHint />
            </div>
          </Section>

          {/* Resolving writes a page, which taking part in a thread does not allow. */}
          {canWriteSpace(session, space.id) ? (
            <Section titleId="resolve" title={t('resolveHeading')} note={<p>{t('resolveNote')}</p>}>
              <ResolveForm
                discussionId={thread.discussion.id}
                title={thread.discussion.title}
                decisionsParentTitle={decisionsParent?.title ?? decisionsParentTemplate(locale).title}
              />
            </Section>
          ) : null}
        </>
      ) : null}
    </article>
  );
}
