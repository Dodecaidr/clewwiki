import { z } from 'zod';

import { apiError, apiJson, readJsonBody, serviceErrorResponse, validationError } from '@/lib/api-response';
import { requireSpace, requireWorkspace } from '@/lib/api-auth';
import { authorizePagesRequest, READ_SCOPES, WRITE_SCOPES } from '@/lib/pages-api';
import { CONTENT_HASH_PATTERN } from '@/lib/pages/content';
import { MAX_BODY_LENGTH, findSection, locateSections } from '@/lib/pages/section-edit';
import { readTrust, toSectionResource } from '@/lib/pages/section-resource';
import { MAX_REVISION_NOTE_LENGTH, getPageById, updatePage } from '@/lib/pages/service';

export const dynamic = 'force-dynamic';

const paramsSchema = z.object({ id: z.uuid(), section: z.string().min(1).max(200) });

const patchBodySchema = z.object({
  /** The section from its heading on. Empty takes it out of the page. */
  body: z.string().max(MAX_BODY_LENGTH),
  note: z.string().max(MAX_REVISION_NOTE_LENGTH).nullish(),
  claim_id: z.uuid().optional(),
  base_section_hash: z.string().regex(CONTENT_HASH_PATTERN),
});

type RouteContext = { params: Promise<{ id: string; section: string }> };

/** One section with its own hash, which is what a write of it is built on. */
export async function GET(request: Request, context: RouteContext) {
  const auth = await authorizePagesRequest(request, READ_SCOPES);
  if (!auth.ok) return auth.response;
  const params = paramsSchema.safeParse(await context.params);
  if (!params.success) return apiError(404, 'not_found', 'Page not found');

  try {
    const existing = await getPageById(auth.workspaceId, params.data.id);
    if (!existing) return apiError(404, 'not_found', 'Page not found');
    const mismatch = requireWorkspace(auth.identity, existing.workspaceId);
    if (mismatch) return mismatch;
    const hidden = requireSpace(auth.identity, existing.spaceId);
    if (hidden) return hidden.status === 403 ? hidden : apiError(404, 'not_found', 'Page not found');
    return apiJson({
        ...toSectionResource(existing, findSection(existing.body, params.data.section)),
        ...(await readTrust(existing)),
      }, auth.headers);
  } catch (error) {
    return serviceErrorResponse(error);
  }
}

/**
 * Replaces one section under a claim on the page or on that section. Refused as
 * stale only when the section itself has changed.
 */
export async function PATCH(request: Request, context: RouteContext) {
  const auth = await authorizePagesRequest(request, WRITE_SCOPES);
  if (!auth.ok) return auth.response;
  const params = paramsSchema.safeParse(await context.params);
  if (!params.success) return apiError(404, 'not_found', 'Page not found');

  try {
    const existing = await getPageById(auth.workspaceId, params.data.id);
    if (!existing) return apiError(404, 'not_found', 'Page not found');
    const mismatch = requireWorkspace(auth.identity, existing.workspaceId);
    if (mismatch) return mismatch;
    const hidden = requireSpace(auth.identity, existing.spaceId);
    if (hidden) return hidden.status === 403 ? hidden : apiError(404, 'not_found', 'Page not found');

    let raw: unknown;
    try {
      raw = await readJsonBody(request);
    } catch {
      return apiError(400, 'validation', 'Request body is not valid JSON');
    }
    const parsed = patchBodySchema.safeParse(raw);
    if (!parsed.success) return validationError(parsed.error);

    const page = await updatePage({
      workspaceId: auth.workspaceId,
      pageId: existing.id,
      actor: auth.actor,
      section: { id: params.data.section, text: parsed.data.body },
      claimId: parsed.data.claim_id ?? '',
      baseContentHash: parsed.data.base_section_hash,
      note: parsed.data.note,
      origin: 'api',
    });

    // A renamed section has a new name, which another section may have had
    // already: it is found by its place, not by its heading.
    const section =
      parsed.data.body.trim() === ''
        ? undefined
        : locateSections(page.body).find((entry) => entry.from === page.sectionFrom);
    if (!section) {
      return apiJson(
        { page_id: page.id, section: null, removed: true, content_hash: page.contentHash, version: page.version },
        auth.headers,
      );
    }
    // The caller has just sent the text; only what the next write needs goes back.
    const { body: _body, ...rest } = toSectionResource(page, section);
    return apiJson(rest, auth.headers);
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
