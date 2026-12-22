import { z } from 'zod';

import { apiError, apiJson, readJsonBody, serviceErrorResponse, validationError } from '@/lib/api-response';
import { fileActorOf, mayReadFile, toFileResource, toFileVersionResource } from '@/lib/files/api';
import { checkFolder, deleteFile, getFileAccess, listFileUses, listFileVersions, MAX_FOLDER_LENGTH, moveFile } from '@/lib/files/service';
import { canSeeSpace } from '@/lib/api-auth';
import type { FileHome } from '@/lib/files/service';
import { authorizePagesRequest, DELETE_SCOPES, READ_SCOPES, WRITE_SCOPES } from '@/lib/pages-api';
import { getPageById, refuseArchived } from '@/lib/pages/service';

export const dynamic = 'force-dynamic';

const paramsSchema = z.object({ fileId: z.uuid() });
const patchSchema = z
  .object({
    name: z.string().min(1).max(400).optional(),
    /** A folder of the space, `` for the top: takes the file off its page. */
    folder: z.string().max(MAX_FOLDER_LENGTH).optional(),
    /** A page of the same space to attach it to. */
    page_id: z.uuid().optional(),
  })
  .refine((value) => value.folder === undefined || value.page_id === undefined, {
    message: 'Give folder or page_id, not both',
  })
  .refine((value) => Object.values(value).some((entry) => entry !== undefined), { message: 'Nothing to change' });
type RouteContext = { params: Promise<{ fileId: string }> };

const NOT_FOUND = () => apiError(404, 'not_found', 'File not found');

/** A file, every version of it, newest first, without their bytes, and the pages that link to it. */
export async function GET(request: Request, context: RouteContext) {
  const auth = await authorizePagesRequest(request, READ_SCOPES);
  if (!auth.ok) return auth.response;

  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) return NOT_FOUND();

  try {
    const file = await getFileAccess(auth.workspaceId, parsed.data.fileId);
    if (!file || !mayReadFile(auth.identity, file)) return NOT_FOUND();
    const [versions, uses] = await Promise.all([
      listFileVersions(auth.workspaceId, file.id),
      listFileUses(auth.workspaceId, file),
    ]);
    return apiJson(
      {
        ...toFileResource(file),
        versions: versions.map((version) => toFileVersionResource(file.id, version)),
        linked_from: uses
          .filter((page) => canSeeSpace(auth.identity, page.spaceId))
          .map((page) => ({ page_id: page.id, title: page.title })),
      },
      auth.headers,
    );
  } catch (error) {
    return serviceErrorResponse(error);
  }
}

/**
 * Renames a file, moves it to another folder of its space, or attaches it to a
 * page of that space. Its id and its versions stay. The address of a page's
 * file is made of the page and the name, so it changes with either: pages that
 * link to it by that address have to be edited. `409` while the name is taken.
 */
export async function PATCH(request: Request, context: RouteContext) {
  const auth = await authorizePagesRequest(request, WRITE_SCOPES);
  if (!auth.ok) return auth.response;

  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) return NOT_FOUND();
  let raw: unknown;
  try {
    raw = await readJsonBody(request);
  } catch {
    return apiError(400, 'validation', 'Request body is not valid JSON');
  }
  const body = patchSchema.safeParse(raw);
  if (!body.success) return validationError(body.error);

  try {
    const file = await getFileAccess(auth.workspaceId, parsed.data.fileId);
    if (!file || !mayReadFile(auth.identity, file)) return NOT_FOUND();
    let home: FileHome | undefined;
    if (body.data.folder !== undefined) {
      home = { spaceId: file.spaceId, folder: checkFolder(body.data.folder) };
    } else if (body.data.page_id !== undefined) {
      const page = await getPageById(auth.workspaceId, body.data.page_id);
      if (!page || page.spaceId !== file.spaceId) return apiError(404, 'not_found', 'Page not found');
      refuseArchived(page);
      home = { pageId: page.id };
    }
    await moveFile({
      workspaceId: auth.workspaceId,
      fileId: file.id,
      name: body.data.name,
      home,
      actor: fileActorOf(auth.identity),
    });
    const moved = await getFileAccess(auth.workspaceId, file.id);
    return moved ? apiJson(toFileResource(moved), auth.headers) : NOT_FOUND();
  } catch (error) {
    return serviceErrorResponse(error);
  }
}

/**
 * Puts a file in the trash with all its versions. Scoped like deleting a page
 * or an image: a token needs `pages:delete` on top of `pages:write`.
 */
export async function DELETE(request: Request, context: RouteContext) {
  const auth = await authorizePagesRequest(request, DELETE_SCOPES);
  if (!auth.ok) return auth.response;

  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) return NOT_FOUND();

  try {
    const file = await getFileAccess(auth.workspaceId, parsed.data.fileId);
    if (!file || !mayReadFile(auth.identity, file)) return NOT_FOUND();
    const removed = await deleteFile({ workspaceId: auth.workspaceId, fileId: file.id, actor: fileActorOf(auth.identity) });
    if (!removed) return NOT_FOUND();
    return apiJson({ file_id: file.id, deleted: true }, auth.headers);
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
