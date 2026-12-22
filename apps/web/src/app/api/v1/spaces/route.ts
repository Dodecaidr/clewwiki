import type { NextResponse } from 'next/server';
import { z } from 'zod';

import {
  apiCreated,
  apiError,
  apiJson,
  readJsonBody,
  serviceErrorResponse,
  validationError,
} from '@/lib/api-response';
import { authenticateRequest } from '@/lib/api-auth';
import type { ApiIdentity } from '@/lib/api-auth';
import { actorOf, authorizePagesRequest, isWorkspaceAdmin, mayWriteSpace, READ_SCOPES } from '@/lib/pages-api';
import { mayCreateSpaces } from '@/lib/roles';
import {
  spaceDescriptionSchema,
  spaceIconSchema,
  spaceKeyInputSchema,
  spaceNameSchema,
} from '@/lib/spaces/keys';
import { toSpaceResource } from '@/lib/spaces/serialize';
import { createSpace, listSpaceSummaries } from '@/lib/spaces/service';

export const dynamic = 'force-dynamic';

const listQuerySchema = z.object({
  include_archived: z.enum(['true', 'false']).default('false'),
});

const createBodySchema = z.object({
  key: spaceKeyInputSchema,
  name: spaceNameSchema,
  description: spaceDescriptionSchema.default(''),
  icon: spaceIconSchema.nullish(),
});

/**
 * The spaces the caller can reach, with how many pages each holds and when one
 * last changed. A token limited to some spaces sees only those; archived
 * spaces are left out unless `include_archived=true`.
 */
export async function GET(request: Request) {
  const auth = await authorizePagesRequest(request, READ_SCOPES);
  if (!auth.ok) return auth.response;

  const parsed = listQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return validationError(parsed.error);

  try {
    const summaries = await listSpaceSummaries(auth.workspaceId, {
      includeArchived: parsed.data.include_archived === 'true',
      spaceIds: auth.identity.spaceIds,
    });
    const includeRepository = isWorkspaceAdmin(auth.identity);
    return apiJson(
      { spaces: summaries.map((space) =>
          toSpaceResource(space, {
            includeRepository,
            canWrite: space.archivedAt === null && mayWriteSpace(auth.identity, space.id),
          }),
        ) },
      auth.headers,
    );
  } catch (error) {
    return serviceErrorResponse(error);
  }
}

/**
 * Creates a space: an administrator, a person an administrator let do it, or an
 * agent of either whose token was issued with `spaces:create`.
 *
 * What an agent makes is closed to everybody but the person it answers to. A
 * key is taken for good, so the refusal says which of the conditions is missing
 * instead of leaving an agent to try again.
 */
function refuseSpaceCreation(identity: ApiIdentity): NextResponse | null {
  if (identity.type === 'user') {
    if (mayCreateSpaces(identity)) return null;
    return apiError(403, 'forbidden', 'An administrator has not let you create spaces');
  }
  if (identity.ownerId !== null && identity.scopes.includes('spaces:create')) return null;
  return apiError(
    403,
    'insufficient_scope',
    'Creating a space takes a token with the spaces:create scope and no space list, whose owner may create spaces',
  );
}

export async function POST(request: Request) {
  const auth = await authenticateRequest(request);
  if (!auth.ok) return auth.response;

  const refused = refuseSpaceCreation(auth.identity);
  if (refused) return refused;

  let raw: unknown;
  try {
    raw = await readJsonBody(request);
  } catch {
    return apiError(400, 'validation', 'Request body is not valid JSON');
  }

  const parsed = createBodySchema.safeParse(raw);
  if (!parsed.success) return validationError(parsed.error);

  const { identity } = auth;
  try {
    const space = await createSpace({
      workspaceId: auth.identity.workspaceId,
      actor: actorOf(auth.identity),
      key: parsed.data.key,
      name: parsed.data.name,
      description: parsed.data.description,
      icon: parsed.data.icon ?? null,
      ...(identity.type === 'agent' && identity.ownerId !== null
        ? { agent: { tokenId: identity.tokenId, ownerId: identity.ownerId } }
        : {}),
      ...(identity.type === 'user' && identity.role !== 'admin' ? { managerId: identity.userId } : {}),
    });
    return apiCreated(
      toSpaceResource(space, { includeRepository: isWorkspaceAdmin(identity), canWrite: true }),
      auth.headers ?? {},
    );
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
