import { z } from 'zod';

import { apiError, serviceErrorResponse } from '@/lib/api-response';
import { requireSpace, requireWorkspace } from '@/lib/api-auth';
import { mayReadFile, receiveUpload, refuseUpload, serveFileVersion, versionParam } from '@/lib/files/api';
import { getFileByName, getFileVersion } from '@/lib/files/service';
import { authorizePagesRequest, READ_SCOPES, WRITE_SCOPES } from '@/lib/pages-api';
import { getPageById, refuseArchived } from '@/lib/pages/service';

export const dynamic = 'force-dynamic';

const paramsSchema = z.object({ id: z.uuid(), name: z.string().min(1) });
type RouteContext = { params: Promise<{ id: string; name: string }> };

const NOT_FOUND = () => apiError(404, 'not_found', 'File not found');

/**
 * Downloads the file called `name` on the page: its latest version, or the one
 * `?version=` names. This address never changes while the file exists, which
 * is what makes it the one to put in a page or a release note.
 */
export async function GET(request: Request, context: RouteContext) {
  const auth = await authorizePagesRequest(request, READ_SCOPES);
  if (!auth.ok) return auth.response;

  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) return NOT_FOUND();
  const wanted = versionParam(new URL(request.url));
  if (wanted === undefined) return apiError(400, 'validation', 'version must be a positive integer or "latest"');

  try {
    const file = await getFileByName(auth.workspaceId, { pageId: parsed.data.id }, parsed.data.name);
    if (!file || !mayReadFile(auth.identity, file)) return NOT_FOUND();

    const version = wanted === null ? file.latest : await getFileVersion(auth.workspaceId, file.id, wanted);
    if (!version) return apiError(404, 'not_found', `The file has no version ${wanted}`);
    return await serveFileVersion(request, auth.workspaceId, file, version, auth.headers);
  } catch (error) {
    return serviceErrorResponse(error);
  }
}

/**
 * Uploads the request body as the file `name` on the page: a new file, or the
 * next version of the one the page already has by that name, in any case.
 * `?note=` says what changed; it is shown with the version and in the inbox of
 * whoever watches the page.
 *
 * Answers `201` with the file when a version was added, and `200` when these
 * bytes already were the latest version — so repeating an upload is harmless.
 * The body is streamed, never held; it must declare its size, and one larger
 * than the instance's limit is refused before a byte is read.
 *
 * Uploading changes no page text, so it takes no claim.
 */
export async function PUT(request: Request, context: RouteContext) {
  const auth = await authorizePagesRequest(request, WRITE_SCOPES, { body: 'file' });
  if (!auth.ok) return auth.response;

  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) return apiError(404, 'not_found', 'Page not found');

  const refused = refuseUpload(request);
  if (refused) return refused;

  try {
    const page = await getPageById(auth.workspaceId, parsed.data.id);
    if (!page) return apiError(404, 'not_found', 'Page not found');
    const mismatch = requireWorkspace(auth.identity, page.workspaceId);
    if (mismatch) return mismatch;
    if (requireSpace(auth.identity, page.spaceId)) return apiError(404, 'not_found', 'Page not found');

    refuseArchived(page);
    return await receiveUpload(request, auth.identity, { pageId: page.id }, parsed.data.name, auth.headers);
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
