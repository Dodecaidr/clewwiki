import { z } from 'zod';

import { apiError, apiJson, serviceErrorResponse, validationError } from '@/lib/api-response';
import { toFileResource } from '@/lib/files/api';
import { listSpaceFolders } from '@/lib/files/folders';
import { checkFolder, FILE_TYPE_FILTERS, listSpaceFiles } from '@/lib/files/service';
import { filesEnabled } from '@/lib/files/store';
import { authorizePagesRequest, READ_SCOPES } from '@/lib/pages-api';
import { resolveSpaceParam } from '@/lib/spaces/access';
import { spaceKeyParamSchema } from '@/lib/spaces/keys';

export const dynamic = 'force-dynamic';

const querySchema = z.object({
  q: z.string().trim().max(200).optional(),
  type: z.enum(FILE_TYPE_FILTERS as ['image', 'document', 'archive', 'other']).optional(),
  folder: z.string().max(400).optional(),
  sort: z.enum(['name', 'updated', 'size']).default('name'),
  limit: z.coerce.number().int().min(1).max(200).default(100),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});

/**
 * The files of a space: its own, in folders, and those attached to its pages.
 * `folder` keeps the space's own files right in that folder (empty for the
 * top); without it every file is listed, whichever way it is there.
 */
export async function GET(request: Request, context: { params: Promise<{ key: string }> }) {
  const auth = await authorizePagesRequest(request, READ_SCOPES);
  if (!auth.ok) return auth.response;

  const key = spaceKeyParamSchema.safeParse((await context.params).key);
  if (!key.success) return apiError(404, 'not_found', 'Space not found');
  const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return validationError(parsed.error);
  const { q, type, folder, sort, limit, offset } = parsed.data;

  try {
    const resolved = await resolveSpaceParam(auth.identity, key.data);
    if (!resolved.ok) return resolved.response;
    const [{ files, more }, folders] = await Promise.all([
      listSpaceFiles(auth.workspaceId, resolved.space.id, {
        query: q,
        type,
        folder: folder === undefined ? undefined : checkFolder(folder),
        sort,
        limit,
        offset,
      }),
      listSpaceFolders(auth.workspaceId, resolved.space.id),
    ]);
    return apiJson(
      {
        space: resolved.space.key,
        uploads_enabled: filesEnabled(),
        files: files.map((file) => ({ ...toFileResource(file), page_title: file.page?.title ?? null })),
        next_offset: more ? offset + limit : null,
        folders: folders.filter((entry) => entry.folder !== '').map((entry) => ({ path: entry.folder, files: entry.count })),
      },
      auth.headers,
    );
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
