import { z } from 'zod';

import { apiCreated, apiError, apiJson, serviceErrorResponse, validationError } from '@/lib/api-response';
import { getAuthBaseUrl } from '@/lib/env';
import { authorizePagesRequest, WRITE_SCOPES } from '@/lib/pages-api';
import { MAX_PACKAGE_BYTES, readSkillPackage } from '@/lib/skills/package';
import { createSkill, getSkillBySlug, listSkillFiles, updateSkill } from '@/lib/skills/service';
import { toSkillResource } from '@/lib/skills/serialize';
import { assertSkillSlug } from '@/lib/skills/validate';
import { resolveSpaceParam } from '@/lib/spaces/access';
import { spaceKeyParamSchema } from '@/lib/spaces/keys';

export const dynamic = 'force-dynamic';

const querySchema = z.object({
  slug: z.string().max(200).optional(),
  check: z.enum(['true', 'false']).optional(),
  /** The `sha256` a check answered with: these findings were read by a person. */
  accept: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
});

/**
 * Takes a skill as a ZIP: `SKILL.md` and the files beside it. `pages:write`.
 *
 * `check=true` reads the archive and saves nothing. An archive with nothing to
 * look at is saved at once. One with findings is saved only by a person who
 * names it by the digest the check gave them; an agent cannot vouch for
 * instructions other agents will follow, so for a token it is a refusal.
 *
 * A slug that is taken is replaced: that is how a new version is uploaded. The
 * method is PUT because a file sent with a session cookie has to be; see
 * `lib/csrf`.
 */
export async function PUT(request: Request, context: { params: Promise<{ key: string }> }) {
  const auth = await authorizePagesRequest(request, WRITE_SCOPES, { body: 'file' });
  if (!auth.ok) return auth.response;

  const key = spaceKeyParamSchema.safeParse((await context.params).key);
  if (!key.success) return apiError(404, 'not_found', 'Space not found');
  const query = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!query.success) return validationError(query.error);

  try {
    const resolved = await resolveSpaceParam(auth.identity, key.data);
    if (!resolved.ok) return resolved.response;
    const { space } = resolved;
    if (space.archivedAt !== null) {
      return apiError(409, 'conflict', 'This space is archived and takes no new skills', { space: space.key });
    }

    const bytes = await readLimited(request, MAX_PACKAGE_BYTES);
    if (bytes === null) return apiError(413, 'validation', 'The archive is larger than 5 MB', { limit_bytes: MAX_PACKAGE_BYTES });
    const slug = query.data.slug?.trim() ? assertSkillSlug(query.data.slug) : undefined;
    const read = readSkillPackage(bytes, { slug });
    const existing = await getSkillBySlug(auth.workspaceId, space.id, read.slug);

    const report = {
      sha256: read.sha256,
      slug: read.slug,
      name: read.name,
      description: read.description,
      version: read.version,
      files: read.files.map((file) => ({ path: file.path, size: file.data.length })),
      findings: read.findings,
      dropped_fields: read.dropped,
      replaces: existing ? { name: existing.name, version: existing.version } : null,
    };
    if (query.data.check === 'true') return apiJson({ saved: false, ...report }, auth.headers);
    if (read.findings.length > 0 && (auth.actor.type === 'agent' || query.data.accept !== read.sha256)) {
      return apiError(
        400,
        'validation',
        auth.actor.type === 'agent'
          ? 'This skill has places a person has to read first. Ask somebody to upload it on the Skills page'
          : 'This skill has places to read first; pass accept with the sha256 of the archive to save it',
        { reason: 'findings', ...report },
      );
    }

    const input = {
      workspaceId: auth.workspaceId,
      spaceId: space.id,
      spaceKey: space.key,
      actor: auth.actor,
      name: read.name,
      description: read.description,
      version: read.version,
      tags: read.tags,
      body: read.body,
      files: read.files,
      slug: read.slug,
    };
    const saved = existing ? await updateSkill(input) : await createSkill(input);
    const resource = toSkillResource(saved, space, { baseUrl: getAuthBaseUrl(), files: await listSkillFiles(saved.id) });
    return existing ? apiJson(resource, auth.headers) : apiCreated(resource, auth.headers);
  } catch (error) {
    return serviceErrorResponse(error);
  }
}

/** The body, or null as soon as it passes the limit. */
async function readLimited(request: Request, limit: number): Promise<Uint8Array | null> {
  if (Number(request.headers.get('content-length') ?? 0) > limit) return null;
  const parts: Uint8Array[] = [];
  let size = 0;
  if (request.body) {
    const reader = request.body.getReader();
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      size += next.value.length;
      if (size > limit) {
        await reader.cancel();
        return null;
      }
      parts.push(next.value);
    }
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  return bytes;
}
