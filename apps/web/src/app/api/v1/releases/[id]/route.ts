import { z } from 'zod';

import { apiError, apiJson, readJsonBody, serviceErrorResponse, validationError } from '@/lib/api-response';
import { releaseResource } from '@/lib/development/api';
import { getRelease, MAX_RELEASE_NOTES, updateRelease } from '@/lib/development/service';
import { actorOf, authorizePagesRequest, WRITE_SCOPES } from '@/lib/pages-api';
import { canView } from '@/lib/spaces/visibility';

export const dynamic = 'force-dynamic';

const bodySchema = z
  .object({
    name: z.string().min(1).max(80).optional(),
    due_on: z.string().max(20).nullish(),
    notes: z.string().max(MAX_RELEASE_NOTES * 2).optional(),
  })
  .strict();

/** Changes a release. An agent writes its notes; what it is called and when it is due is for people to say. */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await authorizePagesRequest(request, WRITE_SCOPES);
  if (!auth.ok) return auth.response;
  let raw: unknown;
  try {
    raw = await readJsonBody(request);
  } catch {
    return apiError(400, 'validation', 'Request body is not valid JSON');
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) return validationError(parsed.error);
  if (auth.identity.type !== 'user' && (parsed.data.name !== undefined || parsed.data.due_on !== undefined)) {
    return apiError(403, 'forbidden', 'An agent token may change the notes of a release, not its name or date');
  }
  const { id } = await context.params;
  if (!z.uuid().safeParse(id).success) return apiError(404, 'not_found', 'Release not found');
  try {
    const release = await getRelease(auth.workspaceId, id);
    if (!release || !canView(auth.identity, release.spaceId)) return apiError(404, 'not_found', 'Release not found');
    const updated = await updateRelease(auth.workspaceId, id, actorOf(auth.identity), {
      name: parsed.data.name,
      dueOn: parsed.data.due_on,
      notes: parsed.data.notes,
    });
    return apiJson({ release: releaseResource(updated) }, auth.headers);
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
