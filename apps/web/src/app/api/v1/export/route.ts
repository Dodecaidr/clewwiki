import { z } from 'zod';

import { apiError, serviceErrorResponse, validationError } from '@/lib/api-response';
import { recordAudit } from '@/lib/audit';
import { getAuthBaseUrl } from '@/lib/env';
import { authorizePagesRequest, isWorkspaceAdmin, READ_SCOPES } from '@/lib/pages-api';
import { exportOrganization } from '@/lib/spaces/export';
import { readOrganizationForExport } from '@/lib/spaces/export-source';
import { getWorkspaceById } from '@/lib/workspace';

export const dynamic = 'force-dynamic';

const querySchema = z.object({
  format: z.enum(['md']).default('md'),
  files: z.enum(['none', 'latest']).default('none'),
});

/**
 * Exports the whole organization: every space, restricted and archived ones
 * too, each in the folder it has in an archive of its own. For a signed-in
 * administrator; a token is `403` whatever its scopes, since what it would take
 * away is everything there is.
 */
export async function GET(request: Request) {
  const auth = await authorizePagesRequest(request, READ_SCOPES);
  if (!auth.ok) return auth.response;
  if (!isWorkspaceAdmin(auth.identity)) {
    return apiError(403, 'forbidden', 'Only a signed-in administrator exports the whole organization');
  }

  const query = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!query.success) return validationError(query.error);

  try {
    const workspace = await getWorkspaceById(auth.workspaceId);
    if (!workspace) return apiError(404, 'not_found', 'Organization not found');
    const source = await readOrganizationForExport(workspace.id, query.data.files === 'latest');
    const exported = exportOrganization({ slug: workspace.slug, origin: getAuthBaseUrl(), ...source });
    await recordAudit({
      workspaceId: workspace.id,
      actorType: auth.actor.type,
      actorId: auth.actor.id,
      action: 'workspace.exported',
      target: workspace.id,
      metadata: { spaces: source.spaces.length, pages: source.places.length, files: query.data.files },
    });
    return new Response(exported.body, {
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
