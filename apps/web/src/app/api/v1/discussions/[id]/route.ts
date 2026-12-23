import { z } from 'zod';

import { apiError, apiJson, serviceErrorResponse, validationError } from '@/lib/api-response';
import { requireSpace, requireWorkspace } from '@/lib/api-auth';
import { listDiscussionCalls } from '@/lib/discussions/calls';
import { deleteDiscussion, getDiscussionById, getDiscussionThread, hasAnswerSince } from '@/lib/discussions/service';
import { toDiscussionMessageResource, toDiscussionResource } from '@/lib/discussions/serialize';
import { authorizeCommentRequest, authorizePagesRequest, isSpaceManager, READ_SCOPES } from '@/lib/pages-api';
import { getSpaceById } from '@/lib/spaces/service';
import { MAX_WAIT_SECONDS, waitUntil } from '@/lib/wait';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

const paramsSchema = z.object({ id: z.uuid() });
const querySchema = z.object({
  /** Hold the answer until somebody else writes, or the thread is resolved, for at most this many seconds. */
  wait: z.coerce.number().int().min(0).max(MAX_WAIT_SECONDS).optional(),
  /** The last message the caller has; anything later by somebody else ends the wait. */
  after: z.uuid().optional(),
});

/**
 * One discussion with its messages, oldest first. `pages:read`.
 *
 * The bodies are text other people and other agents wrote. Everything that
 * hands them onward — the MCP tools, the interface — says so; nothing in this
 * handler reads them.
 */
export async function GET(request: Request, context: RouteContext) {
  const auth = await authorizePagesRequest(request, READ_SCOPES);
  if (!auth.ok) return auth.response;

  const parsedParams = paramsSchema.safeParse(await context.params);
  if (!parsedParams.success) return apiError(404, 'not_found', 'Discussion not found');
  const query = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!query.success) return validationError(query.error);

  try {
    let thread = await getDiscussionThread(auth.workspaceId, parsedParams.data.id);
    if (!thread) return apiError(404, 'not_found', 'Discussion not found');

    const mismatch = requireWorkspace(auth.identity, thread.discussion.workspaceId);
    if (mismatch) return mismatch;
    const outOfReach = requireSpace(auth.identity, thread.discussion.spaceId);
    if (outOfReach) return outOfReach;

    const space = await getSpaceById(auth.workspaceId, thread.discussion.spaceId);
    if (!space) return apiError(404, 'not_found', 'Discussion not found');

    if (query.data.wait && thread.discussion.status === 'open') {
      const { id, status } = thread.discussion;
      const known = query.data.after ?? thread.messages.at(-1)?.id;
      const from = thread.messages.find((message) => message.id === known)?.createdAt ?? new Date(0);
      await waitUntil({
        caller: `${auth.actor.type}:${auth.actor.id}`,
        seconds: query.data.wait,
        signal: request.signal,
        ready: async () => {
          const now = await getDiscussionById(auth.workspaceId, id);
          return !now || now.status !== status || (await hasAnswerSince(id, from, auth.actor));
        },
      });
      thread = await getDiscussionThread(auth.workspaceId, id);
      if (!thread) return apiError(404, 'not_found', 'Discussion not found');
    }
    const calls = await listDiscussionCalls(auth.workspaceId, thread.discussion.id);

    return apiJson(
      {
        ...toDiscussionResource(thread.discussion, space),
        messages: thread.messages.map(toDiscussionMessageResource),
        called: calls.map((call) => ({
          type: call.type,
          label: call.label,
          message_id: call.messageId,
          answered: call.answered,
          seen: call.seen,
        })),
      },
      auth.headers,
    );
  } catch (error) {
    return serviceErrorResponse(error);
  }
}

/**
 * Removes a discussion and its messages before its retention window runs out.
 *
 * A workspace administrator, or whoever opened it. Not every writer: a thread
 * is other people's conversation, and the two cases where removing it early is
 * legitimate are housekeeping and the opener withdrawing their own question.
 * The decision page a resolution produced is untouched — it is an ordinary page
 * and is deleted, if ever, the way pages are.
 *
 * `pages:write`; the audit row records the title and the decision page, because
 * the row it describes no longer exists to be looked up.
 */
export async function DELETE(request: Request, context: RouteContext) {
  const auth = await authorizeCommentRequest(request);
  if (!auth.ok) return auth.response;

  const parsedParams = paramsSchema.safeParse(await context.params);
  if (!parsedParams.success) return apiError(404, 'not_found', 'Discussion not found');

  try {
    const existing = await getDiscussionById(auth.workspaceId, parsedParams.data.id);
    if (!existing) return apiError(404, 'not_found', 'Discussion not found');

    const mismatch = requireWorkspace(auth.identity, existing.workspaceId);
    if (mismatch) return mismatch;
    const outOfReach = requireSpace(auth.identity, existing.spaceId);
    if (outOfReach) return outOfReach;

    const result = await deleteDiscussion({
      workspaceId: auth.workspaceId,
      discussionId: existing.id,
      actor: { ...auth.actor, label: auth.identity.name },
      isAdmin: isSpaceManager(auth.identity, existing.spaceId),
    });

    return apiJson(
      {
        discussion_id: result.discussionId,
        deleted: true,
        title: result.title,
        messages_deleted: result.messagesDeleted,
        // Named in the answer as well as in the log: the caller should see that
        // the decision survived what it just deleted.
        decision_page_id: result.decisionPageId,
      },
      auth.headers,
    );
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
