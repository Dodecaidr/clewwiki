import { z } from 'zod';

import { apiError, apiJson, serviceErrorResponse } from '@/lib/api-response';
import { authenticateRequest, canSeeSpace, requireScopes } from '@/lib/api-auth';
import { fileActorOf } from '@/lib/files/api';
import { getDeletedFile, purgeFile } from '@/lib/files/service';
import { isSpaceManager, DELETE_SCOPES } from '@/lib/pages-api';

export const dynamic = 'force-dynamic';

const paramsSchema = z.object({ fileId: z.uuid() });

/**
 * Deletes a file that is in the trash for good, with every version of it.
 * For people who run the space; no agent token can, however it is scoped.
 */
export async function DELETE(request: Request, context: { params: Promise<{ fileId: string }> }) {
  const auth = await authenticateRequest(request);
  if (!auth.ok) return auth.response;
  const { identity } = auth;
  const scopeError = requireScopes(identity, DELETE_SCOPES);
  if (scopeError) return scopeError;

  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) return apiError(404, 'not_found', 'File not found');

  try {
    const item = await getDeletedFile(identity.workspaceId, parsed.data.fileId);
    if (!item || !canSeeSpace(identity, item.spaceId)) return apiError(404, 'not_found', 'File not found');
    if (!isSpaceManager(identity, item.spaceId)) {
      return apiError(403, 'forbidden', 'Only an administrator of the workspace or of the space can delete for good');
    }
    await purgeFile({ workspaceId: identity.workspaceId, fileId: item.id, actor: fileActorOf(identity) });
    return apiJson({ file_id: item.id, deleted: true }, auth.headers);
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
