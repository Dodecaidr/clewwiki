import Link from 'next/link';

import { personHref } from '@/lib/people/urls';
import { cn } from '@/lib/utils';

/** The name of whoever did something, leading to the page about them. */
export function ActorName({
  type,
  id,
  className,
  children,
}: {
  type: 'user' | 'agent';
  id: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Link href={personHref({ type, id })} className={cn('underline-offset-2 hover:underline', className)}>
      {children}
    </Link>
  );
}
