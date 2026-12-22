import { apiError, apiJson, serviceErrorResponse } from '@/lib/api-response';
import { authorizePagesRequest, mayWriteSpace, READ_SCOPES } from '@/lib/pages-api';
import { listTrash } from '@/lib/pages/places';
import { resolveSpaceParam } from '@/lib/spaces/access';
import { spaceKeyParamSchema } from '@/lib/spaces/keys';

export const dynamic = 'force-dynamic';

/**
 * What is in the trash of a space, newest first: pages, each with how many went
 * with it, and files. Shown to whoever may write in the space.
 */
export async function GET(request: Request, context: { params: Promise<{ key: string }> }) {
  const auth = await authorizePagesRequest(request, READ_SCOPES);
  if (!auth.ok) return auth.response;

  const key = spaceKeyParamSchema.safeParse((await context.params).key);
  if (!key.success) return apiError(404, 'not_found', 'Space not found');

  try {
    const resolved = await resolveSpaceParam(auth.identity, key.data);
    if (!resolved.ok) return resolved.response;
    if (!mayWriteSpace(auth.identity, resolved.space.id)) {
      return apiError(403, 'forbidden', 'The trash is shown to those who may write in the space');
    }
    const items = await listTrash(auth.workspaceId, resolved.space.id);
    return apiJson(
      {
        items: items.map((item) => ({
          type: item.kind,
          id: item.id,
          title: item.title,
          place: item.place,
          pages_below: item.pagesBelow,
          deleted_at: item.at.toISOString(),
          deleted_by: item.by,
        })),
      },
      auth.headers,
    );
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
