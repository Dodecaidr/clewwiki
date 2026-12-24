import { z } from 'zod';

import { requireSpace, requireWorkspace } from '@/lib/api-auth';
import { apiError, apiJson, serviceErrorResponse, validationError } from '@/lib/api-response';
import { listBacklinks } from '@/lib/pages/backlinks';
import { authorizePagesRequest, READ_SCOPES } from '@/lib/pages-api';
import { getPageById } from '@/lib/pages/service';

export const dynamic = 'force-dynamic';

const paramsSchema = z.object({ id: z.uuid() });
const querySchema = z.object({ subtree: z.enum(['true', 'false']).default('false') });

/**
 * The pages that link to this one. With `subtree=true`, those that link to it or
 * to anything below it from outside, which is what a deletion would break.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await authorizePagesRequest(request, READ_SCOPES);
  if (!auth.ok) return auth.response;

  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) return apiError(404, 'not_found', 'Page not found');
  const query = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!query.success) return validationError(query.error);

  try {
    const page = await getPageById(auth.workspaceId, parsed.data.id);
    if (!page) return apiError(404, 'not_found', 'Page not found');
    const mismatch = requireWorkspace(auth.identity, page.workspaceId);
    if (mismatch) return mismatch;
    const hidden = requireSpace(auth.identity, page.spaceId);
    if (hidden) return hidden.status === 403 ? hidden : apiError(404, 'not_found', 'Page not found');

    const links = await listBacklinks(page, {
      spaceIds: auth.identity.spaceIds,
      subtree: query.data.subtree === 'true',
    });
    return apiJson(
      {
        backlinks: links.map((link) => ({
          page_id: link.pageId,
          space: { key: link.spaceKey, name: link.spaceName },
          path: link.path,
          title: link.title,
          kind: link.kind,
          archived: link.archived,
        })),
      },
      auth.headers,
    );
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
