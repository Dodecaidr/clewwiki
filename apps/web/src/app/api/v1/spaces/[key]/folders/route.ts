import { z } from 'zod';

import { apiCreated, apiError, apiJson, readJsonBody, serviceErrorResponse, validationError } from '@/lib/api-response';
import { fileActorOf } from '@/lib/files/api';
import { createFolder, deleteFolder, moveFolder } from '@/lib/files/folders';
import { authorizePagesRequest, DELETE_SCOPES, WRITE_SCOPES } from '@/lib/pages-api';
import { resolveSpaceParam } from '@/lib/spaces/access';
import { spaceKeyParamSchema } from '@/lib/spaces/keys';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ key: string }> };

const pathSchema = z.string().min(1).max(400);
const createSchema = z.object({ path: pathSchema }).strict();
const moveSchema = z.object({ path: pathSchema, to: pathSchema }).strict();

const archived = (key: string) =>
  apiError(409, 'conflict', 'This space is archived and its folders stay as they are', { space: key });

async function bodyOf<T>(request: Request, schema: z.ZodType<T>) {
  let raw: unknown;
  try {
    raw = await readJsonBody(request);
  } catch {
    return { ok: false as const, response: apiError(400, 'validation', 'Request body is not valid JSON') };
  }
  const parsed = schema.safeParse(raw);
  return parsed.success ? { ok: true as const, data: parsed.data } : { ok: false as const, response: validationError(parsed.error) };
}

/** Makes an empty folder, with those above it. `409 name_taken` when it is there. */
export async function POST(request: Request, context: RouteContext) {
  const auth = await authorizePagesRequest(request, WRITE_SCOPES);
  if (!auth.ok) return auth.response;
  const key = spaceKeyParamSchema.safeParse((await context.params).key);
  if (!key.success) return apiError(404, 'not_found', 'Space not found');

  try {
    const resolved = await resolveSpaceParam(auth.identity, key.data);
    if (!resolved.ok) return resolved.response;
    if (resolved.space.archivedAt !== null) return archived(resolved.space.key);
    const target = { workspaceId: auth.workspaceId, spaceId: resolved.space.id, actor: fileActorOf(auth.identity) };
    const body = await bodyOf(request, createSchema);
    if (!body.ok) return body.response;
    return apiCreated({ path: await createFolder({ ...target, path: body.data.path }) }, auth.headers);
  } catch (error) {
    return serviceErrorResponse(error);
  }
}

/** Renames or moves a folder with everything in it: `to` is its whole new path. */
export async function PATCH(request: Request, context: RouteContext) {
  const auth = await authorizePagesRequest(request, WRITE_SCOPES);
  if (!auth.ok) return auth.response;
  const key = spaceKeyParamSchema.safeParse((await context.params).key);
  if (!key.success) return apiError(404, 'not_found', 'Space not found');

  try {
    const resolved = await resolveSpaceParam(auth.identity, key.data);
    if (!resolved.ok) return resolved.response;
    if (resolved.space.archivedAt !== null) return archived(resolved.space.key);
    const target = { workspaceId: auth.workspaceId, spaceId: resolved.space.id, actor: fileActorOf(auth.identity) };
    const body = await bodyOf(request, moveSchema);
    if (!body.ok) return body.response;
    return apiJson({ path: await moveFolder({ ...target, ...body.data }) }, auth.headers);
  } catch (error) {
    return serviceErrorResponse(error);
  }
}

/** Deletes the folder `?path=` names; its files go to the trash. */
export async function DELETE(request: Request, context: RouteContext) {
  const auth = await authorizePagesRequest(request, DELETE_SCOPES);
  if (!auth.ok) return auth.response;
  const key = spaceKeyParamSchema.safeParse((await context.params).key);
  if (!key.success) return apiError(404, 'not_found', 'Space not found');

  try {
    const resolved = await resolveSpaceParam(auth.identity, key.data);
    if (!resolved.ok) return resolved.response;
    if (resolved.space.archivedAt !== null) return archived(resolved.space.key);
    const target = { workspaceId: auth.workspaceId, spaceId: resolved.space.id, actor: fileActorOf(auth.identity) };
    const path = pathSchema.safeParse(new URL(request.url).searchParams.get('path'));
    if (!path.success) return validationError(path.error);
    const { files } = await deleteFolder({ ...target, path: path.data });
    return apiJson({ path: path.data, deleted: true, files_deleted: files }, auth.headers);
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
