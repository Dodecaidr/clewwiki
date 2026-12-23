import { z } from 'zod';

import { apiJson, serviceErrorResponse, validationError } from '@/lib/api-response';
import { mentionSyntax } from '@/lib/mentions/parse';
import { listMentionableInSpace } from '@/lib/mentions/service';
import { authorizePagesRequest, READ_SCOPES } from '@/lib/pages-api';
import { resolveSpaceParam } from '@/lib/spaces/access';
import { spaceKeyParamSchema } from '@/lib/spaces/keys';

export const dynamic = 'force-dynamic';

const querySchema = z.object({ space: spaceKeyParamSchema });

/**
 * Whom a text in this space can address: the people and agents who can open it,
 * each with `mention`, the way to write their name.
 */
export async function GET(request: Request) {
  const auth = await authorizePagesRequest(request, READ_SCOPES);
  if (!auth.ok) return auth.response;
  const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return validationError(parsed.error);

  try {
    const resolved = await resolveSpaceParam(auth.identity, parsed.data.space);
    if (!resolved.ok) return resolved.response;
    const actors = await listMentionableInSpace(auth.workspaceId, resolved.space.id);
    return apiJson(
      {
        space: resolved.space.key,
        mentionable: actors.map((actor) => ({
          type: actor.type,
          id: actor.id,
          name: actor.label,
          mention: mentionSyntax(actor.label),
          ...(actor.type === 'agent' ? { last_seen_at: actor.lastSeenAt?.toISOString() ?? null } : {}),
        })),
      },
      auth.headers,
    );
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
