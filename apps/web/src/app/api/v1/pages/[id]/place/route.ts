import { z } from 'zod';

import { apiError, apiJson, readJsonBody, serviceErrorResponse, validationError } from '@/lib/api-response';
import { requireSpace, requireWorkspace } from '@/lib/api-auth';
import { authorizePagesRequest, claimActorOf, WRITE_SCOPES } from '@/lib/pages-api';
import { placePage } from '@/lib/pages/places';
import { toPageResource } from '@/lib/pages/serialize';
import { getPageById } from '@/lib/pages/service';
import { getSpaceById } from '@/lib/spaces/service';

export const dynamic = 'force-dynamic';

const paramsSchema = z.object({ id: z.uuid() });
const bodySchema = z
  .object({
    /** The page to put it under; `null` for the top of the space. */
    parent_id: z.uuid().nullable().optional(),
    /** The sibling it comes right after; `null` for the first place. */
    after: z.uuid().nullable().optional(),
  })
  .refine((value) => value.parent_id !== undefined || value.after !== undefined, {
    message: 'Give parent_id, after or both',
  });

/**
 * Places a page in the tree of its space: under another page, in another order
 * among its siblings, or both. The order alone changes no page and needs no
 * claim. A new parent changes the page's path: the claim is taken and released
 * here, and `409` while somebody else holds one.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await authorizePagesRequest(request, WRITE_SCOPES);
  if (!auth.ok) return auth.response;

  const parsedParams = paramsSchema.safeParse(await context.params);
  if (!parsedParams.success) return apiError(404, 'not_found', 'Page not found');

  let raw: unknown;
  try {
    raw = await readJsonBody(request);
  } catch {
    return apiError(400, 'validation', 'Request body is not valid JSON');
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) return validationError(parsed.error);

  try {
    const page = await getPageById(auth.workspaceId, parsedParams.data.id);
    if (!page) return apiError(404, 'not_found', 'Page not found');
    const mismatch = requireWorkspace(auth.identity, page.workspaceId);
    if (mismatch) return mismatch;
    const hidden = requireSpace(auth.identity, page.spaceId);
    if (hidden) return hidden.status === 403 ? hidden : apiError(404, 'not_found', 'Page not found');

    const placed = await placePage({
      workspaceId: auth.workspaceId,
      pageId: page.id,
      parentId: parsed.data.parent_id,
      after: parsed.data.after,
      actor: claimActorOf(auth.identity),
    });
    const space = await getSpaceById(auth.workspaceId, placed.spaceId);
    if (!space) return apiError(404, 'not_found', 'Page not found');
    return apiJson({ page: toPageResource(placed, space, { includeBody: false }) }, auth.headers);
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
