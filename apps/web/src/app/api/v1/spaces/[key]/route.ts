import { z } from 'zod';

import { apiError, apiJson, readJsonBody, serviceErrorResponse, validationError } from '@/lib/api-response';
import { authenticateRequest, requireWorkspace } from '@/lib/api-auth';
import { actorOf, authorizePagesRequest, isSpaceManager, isWorkspaceAdmin, mayWriteSpace, READ_SCOPES } from '@/lib/pages-api';
import { repositorySettingsSchema } from '@/lib/repository/settings';
import { resolveSpaceParam } from '@/lib/spaces/access';
import {
  spaceDescriptionSchema,
  spaceIconSchema,
  spaceKeyParamSchema,
  spaceNameSchema,
} from '@/lib/spaces/keys';
import { toSpaceResource } from '@/lib/spaces/serialize';
import { listSpaceSummaries, updateSpace } from '@/lib/spaces/service';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ key: string }> };

const patchBodySchema = z
  .object({
    name: spaceNameSchema.optional(),
    description: spaceDescriptionSchema.optional(),
    icon: spaceIconSchema.nullish(),
    home_page_id: z.uuid().nullable().optional(),
    rules_page_id: z.uuid().nullable().optional(),
    repository: repositorySettingsSchema.nullable().optional(),
    // Visible to its members and to workspace administrators only.
    restricted: z.boolean().optional(),
    // What an open space gives an editor who is not listed in it.
    default_role: z.enum(['editor', 'viewer']).optional(),
  })
  .strict();

/** One space, with its page count. */
export async function GET(request: Request, context: RouteContext) {
  const auth = await authorizePagesRequest(request, READ_SCOPES);
  if (!auth.ok) return auth.response;

  const key = spaceKeyParamSchema.safeParse((await context.params).key);
  if (!key.success) return apiError(404, 'not_found', 'Space not found');

  try {
    const resolved = await resolveSpaceParam(auth.identity, key.data);
    if (!resolved.ok) return resolved.response;
    const mismatch = requireWorkspace(auth.identity, resolved.space.workspaceId);
    if (mismatch) return mismatch;

    const [summary] = await listSpaceSummaries(auth.workspaceId, {
      includeArchived: true,
      spaceIds: [resolved.space.id],
    });
    return apiJson(
      toSpaceResource(summary ?? resolved.space, {
        includeRepository: isWorkspaceAdmin(auth.identity),
        canWrite: resolved.space.archivedAt === null && mayWriteSpace(auth.identity, resolved.space.id),
      }),
      auth.headers,
    );
  } catch (error) {
    return serviceErrorResponse(error);
  }
}

/**
 * Changes a space: name, description, icon, home page, rules page, repository,
 * and whether it is restricted to its members.
 * The key is
 * immutable — it is in every URL and every agent prompt that names the space —
 * and a body that tries to change it is refused rather than half-applied.
 * Administrators of the workspace or of the space; the repository is for the former only.
 */
export async function PATCH(request: Request, context: RouteContext) {
  const auth = await authenticateRequest(request);
  if (!auth.ok) return auth.response;

  const key = spaceKeyParamSchema.safeParse((await context.params).key);
  if (!key.success) return apiError(404, 'not_found', 'Space not found');

  let raw: unknown;
  try {
    raw = await readJsonBody(request);
  } catch {
    return apiError(400, 'validation', 'Request body is not valid JSON');
  }

  if (typeof raw === 'object' && raw !== null && 'key' in raw) {
    return apiError(400, 'validation', 'A space key cannot be changed', {
      fields: { key: ['The key is fixed when the space is created'] },
    });
  }

  const parsed = patchBodySchema.safeParse(raw);
  if (!parsed.success) return validationError(parsed.error);

  try {
    const resolved = await resolveSpaceParam(auth.identity, key.data);
    if (!resolved.ok) return resolved.response;
    const mismatch = requireWorkspace(auth.identity, resolved.space.workspaceId);
    if (mismatch) return mismatch;
    if (!isSpaceManager(auth.identity, resolved.space.id)) return apiError(403, 'forbidden', 'Only an administrator of the workspace or of the space can change it');
    // A repository is reached with credentials that belong to the instance, so
    // pointing a space at one stays with the people who run the workspace.
    if (parsed.data.repository !== undefined && !isWorkspaceAdmin(auth.identity)) {
      return apiError(403, 'forbidden', 'Only a workspace administrator can link a repository');
    }

    const updated = await updateSpace({
      workspaceId: auth.identity.workspaceId,
      spaceId: resolved.space.id,
      actor: actorOf(auth.identity),
      name: parsed.data.name,
      description: parsed.data.description,
      icon: parsed.data.icon,
      homePageId: parsed.data.home_page_id,
      rulesPageId: parsed.data.rules_page_id,
      repository: parsed.data.repository,
      restricted: parsed.data.restricted,
      defaultRole: parsed.data.default_role,
    });
    return apiJson(toSpaceResource(updated, { includeRepository: isWorkspaceAdmin(auth.identity) }), auth.headers ?? {});
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
