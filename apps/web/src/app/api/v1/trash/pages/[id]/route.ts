import { z } from 'zod';

import { apiError, apiJson, serviceErrorResponse } from '@/lib/api-response';
import { authenticateRequest, canSeeSpace, requireScopes } from '@/lib/api-auth';
import { getDeletedPage, purgePage } from '@/lib/pages/places';
import { actorOf, isSpaceManager, DELETE_SCOPES } from '@/lib/pages-api';

export const dynamic = 'force-dynamic';

const paramsSchema = z.object({ id: z.uuid() });

/**
 * Deletes a page that is in the trash for good, with its history, comments, images
 * and files, and the deleted pages below it.
 * For people who run the space; no agent token can, however it is scoped.
 */
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await authenticateRequest(request);
  if (!auth.ok) return auth.response;
  const { identity } = auth;
  const scopeError = requireScopes(identity, DELETE_SCOPES);
  if (scopeError) return scopeError;

  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) return apiError(404, 'not_found', 'Page not found');

  try {
    const item = await getDeletedPage(identity.workspaceId, parsed.data.id);
    if (!item || !canSeeSpace(identity, item.spaceId)) return apiError(404, 'not_found', 'Page not found');
    if (!isSpaceManager(identity, item.spaceId)) {
      return apiError(403, 'forbidden', 'Only an administrator of the workspace or of the space can delete for good');
    }
    const result = await purgePage({ workspaceId: identity.workspaceId, pageId: item.id, actor: actorOf(identity) });
    return apiJson({ page_id: item.id, deleted: true, pages_deleted: result.purged }, auth.headers);
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
