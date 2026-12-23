import { apiError, apiJson, serviceErrorResponse } from '@/lib/api-response';
import { authorizePagesRequest, READ_SCOPES } from '@/lib/pages-api';
import { getSkillBySlug, getSkillRevision } from '@/lib/skills/service';
import { skillMarkdown, toSkillRevisionEntry } from '@/lib/skills/serialize';
import { resolveSpaceParam } from '@/lib/spaces/access';
import { spaceKeyParamSchema } from '@/lib/spaces/keys';

export const dynamic = 'force-dynamic';

/** One earlier state of a skill, with its text and the list of its files. */
export async function GET(request: Request, context: { params: Promise<{ key: string; slug: string; number: string }> }) {
  const auth = await authorizePagesRequest(request, READ_SCOPES);
  if (!auth.ok) return auth.response;
  const params = await context.params;
  const key = spaceKeyParamSchema.safeParse(params.key);
  if (!key.success) return apiError(404, 'not_found', 'Space not found');
  if (!/^[1-9]\d{0,8}$/.test(params.number)) return apiError(404, 'not_found', 'Skill revision not found');

  try {
    const resolved = await resolveSpaceParam(auth.identity, key.data);
    if (!resolved.ok) return resolved.response;
    const skill = await getSkillBySlug(auth.workspaceId, resolved.space.id, params.slug.slice(0, 200));
    if (!skill) return apiError(404, 'not_found', 'Skill not found');
    const revision = await getSkillRevision(skill.id, Number(params.number));
    if (!revision) return apiError(404, 'not_found', 'Skill revision not found');
    return apiJson(
      { ...toSkillRevisionEntry(revision), body: revision.body, skill_md: skillMarkdown(revision) },
      auth.headers,
    );
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
