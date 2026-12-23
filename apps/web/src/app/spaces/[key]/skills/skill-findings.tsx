import { useTranslations } from 'next-intl';

import type { SkillFinding } from '@/lib/skills/inspect';

/** The places in a skill a person should read, grouped by what is there. */
export function SkillFindings({ findings }: { findings: readonly SkillFinding[] }) {
  const t = useTranslations('skills');
  const kinds = [...new Set(findings.map((finding) => finding.kind))];
  return (
    <ul className="grid gap-4 text-sm">
      {kinds.map((kind) => (
        <li key={kind} className="grid gap-1">
          <span className="font-medium">{t(`finding_${kind}`)}</span>
          <ul className="grid gap-1.5">
            {findings
              .filter((finding) => finding.kind === kind)
              .map((finding, index) => (
                <li key={index} className="grid gap-0.5">
                  <span className="break-all text-xs text-muted-foreground">
                    {finding.kind === 'program' ? finding.path : t('findingAt', { path: finding.path, line: finding.line })}
                  </span>
                  {finding.excerpt ? (
                    <code className="block overflow-x-auto whitespace-pre-wrap break-words rounded-(--radius-base) bg-muted px-2 py-1 font-mono text-xs">
                      {finding.excerpt}
                    </code>
                  ) : null}
                </li>
              ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}
