import { z } from 'zod';

import { apiError, serviceErrorResponse, validationError } from '@/lib/api-response';
import { requireWorkspace } from '@/lib/api-auth';
import { recordAudit } from '@/lib/audit';
import { getAuthBaseUrl } from '@/lib/env';
import { authorizePagesRequest, READ_SCOPES } from '@/lib/pages-api';
import { resolveSpaceParam } from '@/lib/spaces/access';
import { exportSpace } from '@/lib/spaces/export';
import { readSpaceForExport } from '@/lib/spaces/export-source';
import { spaceKeyParamSchema } from '@/lib/spaces/keys';

export const dynamic = 'force-dynamic';

const querySchema = z.object({
  format: z.enum(['md']).default('md'),
  /** `latest` puts the latest version of every file beside its page. */
  files: z.enum(['none', 'latest']).default('none'),
});

/**
 * Exports a whole space as a ZIP of Markdown files whose folders mirror the
 * page tree (`KEY/backend.md`, `KEY/backend/auth.md`). Each file carries the
 * same front matter as the single-page export; the images the pages show are
 * under `KEY/_images/`, and links between the pages are relative. `?files=latest` adds the latest
 * version of every file beside its page, and the space's own files under
 * `KEY/_files/`, streamed. `pages:read`; a space the
 * caller cannot see is `404`.
 */
export async function GET(request: Request, context: { params: Promise<{ key: string }> }) {
  const auth = await authorizePagesRequest(request, READ_SCOPES);
  if (!auth.ok) return auth.response;

  const key = spaceKeyParamSchema.safeParse((await context.params).key);
  if (!key.success) return apiError(404, 'not_found', 'Space not found');

  const parsedQuery = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsedQuery.success) return validationError(parsedQuery.error);

  try {
    const resolved = await resolveSpaceParam(auth.identity, key.data);
    if (!resolved.ok) return resolved.response;
    const mismatch = requireWorkspace(auth.identity, resolved.space.workspaceId);
    if (mismatch) return mismatch;

    const workspaceId = auth.workspaceId;
    const spaceId = resolved.space.id;
    const source = await readSpaceForExport(workspaceId, spaceId, parsedQuery.data.files === 'latest');
    const exported = await exportSpace({ space: resolved.space, origin: getAuthBaseUrl(), ...source });
    await recordAudit({
      workspaceId,
      actorType: auth.actor.type,
      actorId: auth.actor.id,
      action: 'space.exported',
      target: spaceId,
      metadata: { space: resolved.space.key, pages: source.pages.length, files: parsedQuery.data.files },
    });

    return new Response(exported.body, {
      status: 200,
      headers: {
        'Content-Type': exported.contentType,
        'Content-Disposition': `attachment; filename="${exported.filename}"`,
        'Cache-Control': 'no-store',
        ...auth.headers,
      },
    });
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
