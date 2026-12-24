import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';

import {
  DeleteCommentButton,
  JumpToBlock,
  PageCommentForm,
  ReplyForm,
  ResolveButton,
} from '@/components/comment-thread-forms';
import { ActorName } from '@/components/actor-name';
import { MentionText } from '@/components/mentions/mention-text';
import { MentionHint } from '@/components/mention-hint';
import { Section } from '@/components/ui/section';
import { Mark } from '@/components/who';
import type { CommentRecord, CommentThread } from '@/lib/comments/service';
import { cn } from '@/lib/utils';
import { getWhen } from '@/lib/when';

interface Viewer {
  userId: string;
  isAdmin: boolean;
  /** False for a viewer, who reads threads and cannot answer, resolve or delete. */
  canWrite: boolean;
}

async function Message({ comment, viewer, about }: { comment: CommentRecord; viewer: Viewer; about?: ReactNode }) {
  const when = await getWhen();
  const own = comment.authorType === 'user' && comment.authorId === viewer.userId;
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
      <Mark type={comment.authorType} name={comment.authorLabel} />
      <div className="grid gap-1">
        {/* A div, not a paragraph: the delete control is a form, and a form cannot sit inside a <p>. */}
        <div className="flex flex-wrap items-baseline gap-x-2 text-sm text-muted-foreground">
          <span>
            <ActorName type={comment.authorType} id={comment.authorId} className="font-semibold text-foreground">
              {comment.authorLabel}
            </ActorName>
            , {when(comment.createdAt)}
          </span>
          {about}
          {viewer.canWrite && (own || viewer.isAdmin) ? <DeleteCommentButton commentId={comment.id} /> : null}
        </div>
        {/* The words of a person or an agent, shown as typed: never rendered as
            Markdown and never treated as part of the page. */}
        <p className="whitespace-pre-wrap text-lg leading-normal [overflow-wrap:anywhere]">
          <MentionText text={comment.body} />
        </p>
      </div>
    </div>
  );
}

async function Thread({ thread, viewer }: { thread: CommentThread; viewer: Viewer }) {
  const t = await getTranslations('comments');
  const { root, anchor } = thread;
  const resolved = root.resolvedAt !== null;

  return (
    <li id={`thread-${root.id}`} className="grid gap-4 border-b border-border py-5 first:pt-0 focus:outline-2 focus:outline-ring">
      <Message
        comment={root}
        viewer={viewer}
        about={anchor.state === 'page' ? <span>{t('anchorPage')}</span> : null}
      />
      <div className="grid gap-4 sm:pl-9">
        {anchor.state === 'page' ? null : (
          <div className="grid gap-1 text-sm text-muted-foreground">
            <blockquote className={cn('border-l-2 pl-3', anchor.state === 'outdated' ? 'border-border line-through' : 'border-foreground')}>
              {anchor.quote}
            </blockquote>
            {anchor.state === 'outdated' ? (
              <p>{anchor.version === null ? t('anchorOutdated') : t('anchorOutdatedSince', { version: anchor.version })}</p>
            ) : (
              <p>
                <JumpToBlock blockIndex={anchor.blockIndex} label={t('jumpToParagraph')} />
              </p>
            )}
          </div>
        )}
        {thread.replies.map((reply) => (
          <Message key={reply.id} comment={reply} viewer={viewer} />
        ))}
        {resolved ? <p className="text-sm text-muted-foreground">{t('resolvedBy', { name: root.resolvedByLabel ?? '—' })}</p> : null}
        {viewer.canWrite ? (
          <div className="flex flex-wrap items-start gap-2">
            {resolved ? null : <ReplyForm threadId={root.id} />}
            <ResolveButton threadId={root.id} resolved={resolved} />
          </div>
        ) : null}
      </div>
    </li>
  );
}

/**
 * The comment threads of a page, under its text.
 *
 * Unresolved threads are open; resolved ones are one click away, because a
 * resolved thread is the record of what a reviewer asked for and what was done.
 */
export async function CommentsPanel({
  pageId,
  version,
  open,
  resolved,
  viewer,
  canComment,
}: {
  pageId: string;
  version: number;
  open: CommentThread[];
  resolved: CommentThread[];
  viewer: Viewer;
  canComment: boolean;
}) {
  const t = await getTranslations('comments');

  return (
    <Section
      id="comments"
      title={t('title')}
      note={
        <>
          <p>{open.length === 0 ? t('empty') : t('openCount', { count: open.length })}</p>
          {canComment ? <p>{t('pageCommentHint')}</p> : null}
        </>
      }
    >
      {open.length > 0 ? (
        <ul className="mb-6">
          {open.map((thread) => (
            <Thread key={thread.root.id} thread={thread} viewer={viewer} />
          ))}
        </ul>
      ) : null}

      {canComment ? (
        <div className="grid gap-3">
          <PageCommentForm pageId={pageId} version={version} />
          <MentionHint />
        </div>
      ) : null}

      {resolved.length > 0 ? (
        <details className="mt-6">
          <summary className="tlink inline-block cursor-pointer list-none">{t('resolvedHeading', { count: resolved.length })}</summary>
          <ul className="mt-5">
            {resolved.map((thread) => (
              <Thread key={thread.root.id} thread={thread} viewer={viewer} />
            ))}
          </ul>
        </details>
      ) : null}
    </Section>
  );
}
