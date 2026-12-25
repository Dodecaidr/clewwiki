import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { Section } from '@/components/ui/section';
import { When } from '@/components/when';
import { Who } from '@/components/who';
import { resolveActors } from '@/lib/reviews/service';
import type { ChangedSkill } from '@/lib/skills/service';
import { spaceSkillHref, spaceSkillRevisionHref } from '@/lib/spaces/urls';

/** Skills that were written lately. Nothing accepts a skill, so what helps is to know which to open. */
export async function ChangedSkills({
  workspaceId,
  skills,
  note,
  withSpace = false,
}: {
  workspaceId: string;
  skills: ChangedSkill[];
  note: string;
  withSpace?: boolean;
}) {
  if (skills.length === 0) return null;
  const t = await getTranslations('changedSkills');
  const nameOf = await resolveActors(workspaceId, skills.map((skill) => skill.by));
  return (
    <Section titleId="changed-skills" title={t('heading', { count: skills.length })} note={<p>{note}</p>}>
      <ul className="rows">
        {skills.map((skill) => (
          <li key={`${skill.space.key}/${skill.slug}`} className="row">
            <div>
              <Link
                href={
                  skill.number > 1
                    ? spaceSkillRevisionHref(skill.space.key, skill.slug, skill.number)
                    : spaceSkillHref(skill.space.key, skill.slug)
                }
                className="row-title cover"
              >
                {skill.name}
              </Link>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {withSpace ? `${skill.space.name}, ` : ''}
                {skill.versions === skill.number ? t('created') : t('versions', { count: skill.versions })}
              </p>
            </div>
            <Who type={skill.by.type} id={skill.by.id} name={nameOf(skill.by).label} className="shrink-0">
              <When at={skill.at} />
            </Who>
          </li>
        ))}
      </ul>
    </Section>
  );
}
