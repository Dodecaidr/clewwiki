import { z } from 'zod';

import { apiError, apiJson, serviceErrorResponse } from '@/lib/api-response';
import { authenticateRequest, canSeeSpace, requireScopes } from '@/lib/api-auth';
import { fileActorOf, toFileResource } from '@/lib/files/api';
import { getDeletedFile, getFileAccess, undeleteFile } from '@/lib/files/service';
import { WRITE_SCOPES } from '@/lib/pages-api';
import { mayRestore } from '@/lib/trash';

export const dynamic = 'force-dynamic';

const paramsSchema = z.object({ fileId: z.uuid() });

/**
 * Takes a file out of the trash with all its versions. For people: whoever runs
 * the space, or the writer who deleted it. `conflict` while another file has
 * its name in the same place.
 */
export async function POST(request: Request, context: { params: Promise<{ fileId: string }> }) {
  const auth = await authenticateRequest(request);
  if (!auth.ok) return auth.response;
  const { identity } = auth;
  const scopeError = requireScopes(identity, WRITE_SCOPES);
  if (scopeError) return scopeError;
  if (identity.type !== 'user') return apiError(403, 'forbidden', 'Only a person can take a file out of the trash');

  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) return apiError(404, 'not_found', 'File not found');

  try {
    const file = await getDeletedFile(identity.workspaceId, parsed.data.fileId);
    if (!file || !canSeeSpace(identity, file.spaceId)) return apiError(404, 'not_found', 'File not found');
    if (!mayRestore(identity, file)) {
      return apiError(403, 'forbidden', 'Only an administrator, or the writer who deleted it, can restore a file');
    }
    await undeleteFile({ workspaceId: identity.workspaceId, fileId: file.id, actor: fileActorOf(identity) });
    const restored = await getFileAccess(identity.workspaceId, file.id);
    // Its page may still be in the trash; the file then comes back with it.
    return apiJson(restored ? toFileResource(restored) : { file_id: file.id }, auth.headers);
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
