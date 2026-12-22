import { z } from 'zod';

import { apiError, apiJson, serviceErrorResponse } from '@/lib/api-response';
import { requireSpace, requireWorkspace } from '@/lib/api-auth';
import { authorizePagesRequest, WRITE_SCOPES } from '@/lib/pages-api';
import { unarchivePage } from '@/lib/pages/places';
import { getPageById } from '@/lib/pages/service';

export const dynamic = 'force-dynamic';

const paramsSchema = z.object({ id: z.uuid() });

/**
 * Takes a page out of the archive with what was archived along with it.
 * `conflict` while the page above it is archived.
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

    const result = await unarchivePage({ workspaceId: auth.workspaceId, pageId: page.id, actor: auth.actor });
    return apiJson({ page_id: page.id, archived: false, pages_unarchived: result.unarchived }, auth.headers);
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
