import { apiError, serviceErrorResponse } from '@/lib/api-response';
import { authorizePagesRequest, READ_SCOPES } from '@/lib/pages-api';
import { getSkillBySlug, readSkillFiles } from '@/lib/skills/service';
import { skillMarkdown } from '@/lib/skills/serialize';
import { resolveSpaceParam } from '@/lib/spaces/access';
import { spaceKeyParamSchema } from '@/lib/spaces/keys';
import { createZip } from '@/lib/spaces/zip';

export const dynamic = 'force-dynamic';

/** A skill as a ZIP, in a folder named after its slug: what an upload takes back. */
export async function GET(request: Request, context: { params: Promise<{ key: string; slug: string }> }) {
  const auth = await authorizePagesRequest(request, READ_SCOPES);
  if (!auth.ok) return auth.response;
  const params = await context.params;
  const key = spaceKeyParamSchema.safeParse(params.key);
  if (!key.success) return apiError(404, 'not_found', 'Space not found');

  try {
    const resolved = await resolveSpaceParam(auth.identity, key.data);
    if (!resolved.ok) return resolved.response;
    const skill = await getSkillBySlug(auth.workspaceId, resolved.space.id, params.slug.slice(0, 200));
    if (!skill) return apiError(404, 'not_found', 'Skill not found');

    const archive = createZip([
      { name: `${skill.slug}/SKILL.md`, data: new TextEncoder().encode(skillMarkdown(skill)), modifiedAt: skill.updatedAt },
      ...(await readSkillFiles(skill.id)).map((file) => ({
        name: `${skill.slug}/${file.path}`,
        data: file.data,
        modifiedAt: skill.updatedAt,
      })),
    ]);
    return new Response(new Uint8Array(archive), {
      headers: {
        ...auth.headers,
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${skill.slug}.zip"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
