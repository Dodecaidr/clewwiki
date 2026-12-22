import { z } from 'zod';

import { apiError, serviceErrorResponse } from '@/lib/api-response';
import { receiveUpload, refuseUpload } from '@/lib/files/api';
import { checkFolder } from '@/lib/files/service';
import { authorizePagesRequest, WRITE_SCOPES } from '@/lib/pages-api';
import { resolveSpaceParam } from '@/lib/spaces/access';
import { spaceKeyParamSchema } from '@/lib/spaces/keys';

export const dynamic = 'force-dynamic';

const paramsSchema = z.object({ key: spaceKeyParamSchema, name: z.string().min(1) });

/**
 * Uploads the request body as a file of the space itself, in the folder that
 * `?folder=` names (`designs/2026`; the top without it). Everything else is as
 * for a file of a page: a name that is already there gets its next version, and
 * the same bytes again answer `200` and add nothing.
 */
export async function PUT(request: Request, context: { params: Promise<{ key: string; name: string }> }) {
  const auth = await authorizePagesRequest(request, WRITE_SCOPES, { body: 'file' });
  if (!auth.ok) return auth.response;

  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) return apiError(404, 'not_found', 'Space not found');
  const refused = refuseUpload(request);
  if (refused) return refused;

  try {
    const resolved = await resolveSpaceParam(auth.identity, parsed.data.key);
    if (!resolved.ok) return resolved.response;
    if (resolved.space.archivedAt !== null) {
      return apiError(409, 'conflict', 'This space is archived and takes no new files', { space: resolved.space.key });
    }
    const folder = checkFolder(new URL(request.url).searchParams.get('folder'));
    return await receiveUpload(
      request,
      auth.identity,
      { spaceId: resolved.space.id, folder },
      parsed.data.name,
      auth.headers,
    );
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
