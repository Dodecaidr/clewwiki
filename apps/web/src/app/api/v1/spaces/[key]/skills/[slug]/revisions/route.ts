import { apiError, apiJson, serviceErrorResponse } from '@/lib/api-response';
import { authorizePagesRequest, READ_SCOPES } from '@/lib/pages-api';
import { getSkillBySlug, listSkillRevisions } from '@/lib/skills/service';
import { toSkillRevisionEntry } from '@/lib/skills/serialize';
import { resolveSpaceParam } from '@/lib/spaces/access';
import { spaceKeyParamSchema } from '@/lib/spaces/keys';

export const dynamic = 'force-dynamic';

/** The history of a skill, newest first: the last hundred writes, without their text. */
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
    const revisions = await listSkillRevisions(skill.id);
    return apiJson({ slug: skill.slug, revisions: revisions.map(toSkillRevisionEntry) }, auth.headers);
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
