import { z } from 'zod';

import { apiError, apiJson, serviceErrorResponse } from '@/lib/api-response';
import { requireSpace, requireWorkspace } from '@/lib/api-auth';
import { authorizePagesRequest, WRITE_SCOPES } from '@/lib/pages-api';
import { archivePage } from '@/lib/pages/places';
import { getPageById } from '@/lib/pages/service';

export const dynamic = 'force-dynamic';

const paramsSchema = z.object({ id: z.uuid() });

/**
 * Archives a page with everything below it: still read at its address, left out of
 * the tree, of lists and of search, and refused to writers. `conflict` while
 * somebody else holds a claim in it.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await authorizePagesRequest(request, WRITE_SCOPES);
  if (!auth.ok) return auth.response;

  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) return apiError(404, 'not_found', 'Page not found');

  try {
    const page = await getPageById(auth.workspaceId, parsed.data.id);
    if (!page) return apiError(404, 'not_found', 'Page not found');
    const mismatch = requireWorkspace(auth.identity, page.workspaceId);
    if (mismatch) return mismatch;
    const hidden = requireSpace(auth.identity, page.spaceId);
    if (hidden) return hidden.status === 403 ? hidden : apiError(404, 'not_found', 'Page not found');

    const result = await archivePage({ workspaceId: auth.workspaceId, pageId: page.id, actor: auth.actor });
    return apiJson({ page_id: page.id, archived: true, pages_archived: result.archived }, auth.headers);
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
