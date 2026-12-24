import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';

import { ActorName } from '@/components/actor-name';
import { initials } from '@/lib/people/initials';
import { cn } from '@/lib/utils';

/** The circle of a person or the square of an agent. */
export function Mark({ type, name }: { type: 'user' | 'agent'; name: string }) {
  const t = useTranslations('common');
  return (
    <span aria-hidden className={cn('mark', type === 'agent' ? 'mark-agent' : 'mark-user')}>
      {type === 'agent' ? t('agentMark') : initials(name)}
    </span>
  );
}

/** Who did something and, after a comma, when or what else there is to say. */
export function Who({
  type,
  id,
  name,
  children,
  className,
}: {
  type: 'user' | 'agent';
  /** Without it the name is not a link: there is nobody left to lead to. */
  id?: string | null;
  name: string;
  children?: ReactNode;
  className?: string;
}) {
  const t = useTranslations('common');
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-2 text-sm text-muted-foreground', className)}>
      <Mark type={type} name={name} />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {type === 'agent' ? <span className="sr-only">{t('agentWord')} </span> : null}
        {id ? (
          <ActorName type={type} id={id} className="above">
            {name}
          </ActorName>
        ) : (
          name
        )}
        {children ? <>, {children}</> : null}
      </span>
    </span>
  );
}
