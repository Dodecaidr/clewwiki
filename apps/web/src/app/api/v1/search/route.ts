import { z } from 'zod';

import { apiJson, serviceErrorResponse, validationError } from '@/lib/api-response';
import { searchFileNames } from '@/lib/files/service';
import { fileAddress } from '@/lib/files/urls';
import { authorizePagesRequest, READ_SCOPES } from '@/lib/pages-api';
import { searchPages } from '@/lib/pages/service';
import { toSearchHitResource } from '@/lib/pages/serialize';
import { listUnreviewed } from '@/lib/reviews/service';
import { resolveSpaceParam, visibleSpaces } from '@/lib/spaces/access';

export const dynamic = 'force-dynamic';

const querySchema = z.object({
  q: z.string().trim().min(1).max(500),
  space: z.string().min(1).max(20).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  kind: z.enum(['technical', 'human', 'any']).default('any'),
  archived: z.enum(['true', 'false']).default('false'),
});

/**
 * Full-text search in one space (`?space=KEY`) or across every unarchived space
 * the caller can see.
 *
 * When no page has every word, `partial` is true and the results are pages that
 * have some of them, or words spelled almost the same. `files` are the files
 * whose name has every word.
 *
 * Archived pages are left out unless `archived=true`.
 *
 * Snippets come back as plain text with no markup: the source of a snippet is
 * stored page content, and wrapping it in tags on the way out would invite a
 * consumer to render it as markup. The result is data about a page, not a
 * fragment of document to display unescaped.
 */
export async function GET(request: Request) {
  const auth = await authorizePagesRequest(request, READ_SCOPES);
  if (!auth.ok) return auth.response;

  const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return validationError(parsed.error);

  try {
    let spaceIds: string[];
    if (parsed.data.space) {
      const resolved = await resolveSpaceParam(auth.identity, parsed.data.space);
      if (!resolved.ok) return resolved.response;
      spaceIds = [resolved.space.id];
    } else {
      spaceIds = (await visibleSpaces(auth.identity)).map((space) => space.id);
    }

    const hits = await searchPages(auth.workspaceId, {
      query: parsed.data.q,
      spaceIds,
      limit: parsed.data.limit,
      kind: parsed.data.kind === 'any' ? undefined : parsed.data.kind,
      includeArchived: parsed.data.archived === 'true',
    });

    const [unreviewed, files] = await Promise.all([
      listUnreviewed(auth.workspaceId, hits.map((hit) => hit.pageId)),
      searchFileNames(auth.workspaceId, spaceIds, parsed.data.q, parsed.data.limit),
    ]);

    return apiJson(
      {
        query: parsed.data.q,
        partial: hits.some((hit) => hit.partial),
        results: hits.map((hit) => toSearchHitResource(hit, unreviewed.has(hit.pageId))),
        files: files.map((file) => ({
          file_id: file.id,
          name: file.name,
          folder: file.folder,
          page_id: file.pageId,
          bytes: file.byteSize,
          url: fileAddress(file),
          updated_at: file.updatedAt.toISOString(),
        })),
      },
      auth.headers,
    );
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
