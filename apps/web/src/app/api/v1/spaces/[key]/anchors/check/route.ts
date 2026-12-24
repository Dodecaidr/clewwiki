import { z } from 'zod';

import { checkSpaceAnchors, SPACE_CHECK_BUDGET } from '@/lib/anchors/service';
import { toAnchorResource } from '@/lib/anchors/serialize';
import { apiError, apiJson, readJsonBody, serviceErrorResponse, validationError } from '@/lib/api-response';
import { requireWorkspace } from '@/lib/api-auth';
import { getAppBaseUrl } from '@/lib/env';
import { authorizePagesRequest, WRITE_SCOPES } from '@/lib/pages-api';
import { resolveSpaceParam } from '@/lib/spaces/access';
import { spaceKeyParamSchema } from '@/lib/spaces/keys';
import { spacePageHref } from '@/lib/spaces/urls';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ key: string }> };

const bodySchema = z
  .object({
    ref: z.string().trim().min(1).max(200).optional(),
    /** False to look without storing: for a branch that is not merged yet. */
    store: z.boolean().default(true),
  })
  .strict();

/**
 * Checks every anchor of a space against its repository in one request, which
 * is what a CI job after a merge needs. `ok` is the whole answer for the job;
 * `problems` is what a person reads when it is false.
 */
export async function POST(request: Request, context: RouteContext) {
  const auth = await authorizePagesRequest(request, WRITE_SCOPES);
  if (!auth.ok) return auth.response;

  const key = spaceKeyParamSchema.safeParse((await context.params).key);
  if (!key.success) return apiError(404, 'not_found', 'Space not found');

  let raw: unknown;
  try {
    raw = await readJsonBody(request);
  } catch {
    return apiError(400, 'validation', 'Request body is not valid JSON');
  }
  const parsed = bodySchema.safeParse(raw ?? {});
  if (!parsed.success) return validationError(parsed.error);

  try {
    const resolved = await resolveSpaceParam(auth.identity, key.data);
    if (!resolved.ok) return resolved.response;
    const mismatch = requireWorkspace(auth.identity, resolved.space.workspaceId);
    if (mismatch) return mismatch;

    const { result, titles } = await checkSpaceAnchors({
      workspaceId: auth.workspaceId,
      space: resolved.space,
      actor: auth.actor,
      ref: parsed.data.ref,
      store: parsed.data.store,
      budget: SPACE_CHECK_BUDGET,
    });
    const unchecked = new Set(result.uncheckedAnchorIds);
    const checked = result.anchors.filter((anchor) => !unchecked.has(anchor.id));
    const states = { fresh: 0, stale: 0, 'moved-renamed': 0, lost: 0 };
    for (const anchor of checked) states[anchor.state] += 1;

    return apiJson(
      {
        space: { key: resolved.space.key, name: resolved.space.name },
        // An unfinished check has not shown that everything is in order.
        ok: result.complete && states.fresh === checked.length,
        stored: parsed.data.store,
        ref: result.ref,
        commit: result.commit === '' ? null : result.commit,
        checked_at: result.checkedAt.toISOString(),
        complete: result.complete,
        total: result.anchors.length,
        states,
        problems: checked
          .filter((anchor) => anchor.state !== 'fresh')
          .map((anchor) => ({
            page_title: titles.get(anchor.pageId) ?? '',
            page_url: new URL(spacePageHref(resolved.space.key, anchor.pageId), getAppBaseUrl()).toString(),
            ...toAnchorResource(anchor),
          })),
        unchecked_anchor_ids: result.uncheckedAnchorIds,
        budget: {
          files_read: result.budget.filesRead,
          bytes_read: result.budget.bytesRead,
          elapsed_ms: result.budget.elapsedMs,
          limit: result.budget.limit,
        },
      },
      auth.headers,
    );
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
