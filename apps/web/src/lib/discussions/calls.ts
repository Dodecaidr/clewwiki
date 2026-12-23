import 'server-only';

import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { agentTokens, discussionMessages, inboxMarks, mentions, users } from '@clewwiki/db';

import { getDatabase } from '../db';

/**
 * Whom a thread called by name, and what came of it: nothing yet, seen, or an
 * answer. Derived from the messages and the read marks, like the inbox itself.
 */
export interface DiscussionCall {
  type: 'user' | 'agent';
  id: string;
  label: string;
  /** The last message that named them. */
  messageId: string;
  at: Date;
  /** They wrote in the thread after it. */
  answered: boolean;
  /** An agent has marked its inbox read since. Null for people: their reading is not reported. */
  seen: boolean | null;
}

export async function listDiscussionCalls(workspaceId: string, discussionId: string): Promise<DiscussionCall[]> {
  const db = getDatabase();
  const rows = await db
    .select({
      type: mentions.actorType,
      id: mentions.actorId,
      messageId: discussionMessages.id,
      at: discussionMessages.createdAt,
      person: users.name,
      agent: agentTokens.name,
    })
    .from(mentions)
    .innerJoin(discussionMessages, eq(discussionMessages.id, mentions.messageId))
    .leftJoin(users, and(eq(mentions.actorType, 'user'), eq(users.id, mentions.actorId)))
    .leftJoin(agentTokens, and(eq(mentions.actorType, 'agent'), eq(sql`${agentTokens.id}::text`, mentions.actorId)))
    .where(and(eq(mentions.workspaceId, workspaceId), eq(discussionMessages.discussionId, discussionId)))
    .orderBy(asc(discussionMessages.createdAt));
  if (rows.length === 0) return [];

  const last = new Map(rows.map((row) => [`${row.type}:${row.id}`, row]));
  const ids = [...last.values()].map((row) => row.id);
  const [written, marks] = await Promise.all([
    db
      .select({ type: discussionMessages.authorType, id: discussionMessages.authorId, at: discussionMessages.createdAt })
      .from(discussionMessages)
      .where(and(eq(discussionMessages.discussionId, discussionId), inArray(discussionMessages.authorId, ids))),
    db
      .select({ id: inboxMarks.actorId, seenAt: inboxMarks.seenAt })
      .from(inboxMarks)
      .where(
        and(eq(inboxMarks.workspaceId, workspaceId), eq(inboxMarks.actorType, 'agent'), inArray(inboxMarks.actorId, ids)),
      ),
  ]);
  return [...last.values()].flatMap((row) => {
    const label = row.type === 'user' ? row.person : row.agent;
    if (label === null) return [];
    const answered = written.some((message) => message.type === row.type && message.id === row.id && message.at > row.at);
    const mark = marks.find((entry) => entry.id === row.id);
    return [
      {
        type: row.type,
        id: row.id,
        label,
        messageId: row.messageId,
        at: row.at,
        answered,
        seen: row.type === 'agent' ? answered || (mark !== undefined && mark.seenAt >= row.at) : null,
      },
    ];
  });
}
