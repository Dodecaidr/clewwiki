import { z } from 'zod';

import { requireSpace, requireWorkspace } from '@/lib/api-auth';
import { apiError, apiJson, readJsonBody, serviceErrorResponse, validationError } from '@/lib/api-response';
import { WRITE_SCOPES, authorizePagesRequest } from '@/lib/pages-api';
import { getPageById } from '@/lib/pages/service';
import { restorePageVersion } from '@/lib/reviews/service';

export const dynamic = 'force-dynamic';

const paramsSchema = z.object({
  id: z.uuid(),
  version: z.coerce.number().int().min(1).max(2_147_483_647),
});

const bodySchema = z
  .object({
    /** The newest version the person was looking at; it must still be the newest. */
    current_version: z.number().int().min(1).max(2_147_483_647),
  })
  .strict();

/**
 * Brings back an earlier version as a new one.
 *
 * For people only. An agent that wants old text back reads that version and
 * writes it under a claim, so that its write waits for review like its others.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string; version: string }> }) {
  const auth = await authorizePagesRequest(request, WRITE_SCOPES);
  if (!auth.ok) return auth.response;
  if (auth.identity.type !== 'user') {
    return apiError(
      403,
      'forbidden',
      'Versions are restored by signed-in people only. Read the version and write its body under a claim instead.',
    );
  }

  const params = paramsSchema.safeParse(await context.params);
  if (!params.success) return apiError(404, 'not_found', 'Version not found');

  let raw: unknown;
  try {
    raw = await readJsonBody(request);
  } catch {
    return apiError(400, 'validation', 'Request body is not valid JSON');
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) return validationError(parsed.error);

  try {
    const page = await getPageById(auth.workspaceId, params.data.id);
    if (!page) return apiError(404, 'not_found', 'Page not found');
    const mismatch = requireWorkspace(auth.identity, page.workspaceId);
    if (mismatch) return mismatch;
    const hidden = requireSpace(auth.identity, page.spaceId);
    if (hidden) return hidden.status === 403 ? hidden : apiError(404, 'not_found', 'Page not found');

    const restored = await restorePageVersion({
      workspaceId: auth.workspaceId,
      pageId: page.id,
      version: params.data.version,
      headVersion: parsed.data.current_version,
      person: { id: auth.identity.userId, label: auth.identity.name },
    });
    return apiJson(
      { page_id: restored.id, version: restored.version, restored_from: params.data.version, content_hash: restored.contentHash },
      auth.headers,
    );
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
