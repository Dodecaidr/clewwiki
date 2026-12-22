import { z } from 'zod';

import { apiError, apiJson, readJsonBody, serviceErrorResponse, validationError } from '@/lib/api-response';
import { authenticateRequest, canSeeSpace, requireScopes } from '@/lib/api-auth';
import { actorOf, WRITE_SCOPES } from '@/lib/pages-api';
import { getDeletedPage } from '@/lib/pages/places';
import { getPageById, restorePage } from '@/lib/pages/service';
import { mayRestore } from '@/lib/trash';

export const dynamic = 'force-dynamic';

const paramsSchema = z.object({ id: z.uuid() });
const bodySchema = z.object({ relocate: z.boolean().default(false) });

/**
 * Restores a soft-deleted page and the subtree deleted with it.
 *
 * For people: whoever runs the space, or the writer who deleted the page. An
 * agent token carries scopes but no role, so no token can undo a delete however
 * it is scoped — the same rule force-releasing a claim follows.
 *
 * A path that a live page has taken since, and a parent that is deleted,
 * archived or elsewhere, answer `conflict` with a `reason`. With
 * `{"relocate": true}` the page is then put at the top of the space instead.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await authenticateRequest(request);
  if (!auth.ok) return auth.response;

  const { identity } = auth;
  const scopeError = requireScopes(identity, WRITE_SCOPES);
  if (scopeError) return scopeError;
  if (identity.type !== 'user') return apiError(403, 'forbidden', 'Only a person can restore a page');

  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) return apiError(404, 'not_found', 'Page not found');

  let raw: unknown = {};
  if (request.headers.get('content-length') !== '0' && request.body !== null) {
    try {
      raw = await readJsonBody(request);
    } catch {
      return apiError(400, 'validation', 'Request body is not valid JSON');
    }
  }
  const body = bodySchema.safeParse(raw ?? {});
  if (!body.success) return validationError(body.error);

  try {
    // The workspace is in the queries themselves: a page from another
    // workspace is not found rather than forbidden.
    const page = await getDeletedPage(identity.workspaceId, parsed.data.id);
    if (!page) {
      const live = await getPageById(identity.workspaceId, parsed.data.id);
      return live && canSeeSpace(identity, live.spaceId)
        ? apiError(409, 'conflict', 'Page is not deleted')
        : apiError(404, 'not_found', 'Page not found');
    }
    if (!canSeeSpace(identity, page.spaceId)) return apiError(404, 'not_found', 'Page not found');
    if (!mayRestore(identity, page)) {
      return apiError(403, 'forbidden', 'Only an administrator, or the writer who deleted it, can restore a page');
    }
    const result = await restorePage({
      workspaceId: identity.workspaceId,
      pageId: page.id,
      actor: actorOf(identity),
      relocate: body.data.relocate,
    });
    return apiJson(
      { page_id: parsed.data.id, restored: true, pages_restored: result.restored, path: result.path },
      auth.headers,
    );
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
