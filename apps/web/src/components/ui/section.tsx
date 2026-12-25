import { useId } from 'react';
import type { ComponentProps, ReactNode } from 'react';

import { cn } from '@/lib/utils';

/** A part of a screen: its name and a word about it on the left, the content on the right. */
export function Section({
  title,
  titleId,
  note,
  knot,
  children,
  className,
  ...props
}: Omit<ComponentProps<'section'>, 'title'> & {
  title: ReactNode;
  titleId?: string;
  note?: ReactNode;
  /** In a thread: who last did something here. */
  knot?: 'user' | 'agent';
}) {
  const ownId = useId();
  const headingId = titleId ?? ownId;
  return (
    <section aria-labelledby={headingId} className={cn('sec', className)} {...props}>
      {knot ? <span aria-hidden className={`knot knot-${knot}`} /> : null}
      <div className="grid grid-cols-[minmax(0,1fr)] content-start justify-items-start gap-2 text-sm text-muted-foreground">
        <h2 id={headingId} className="sec-title text-foreground">
          {title}
        </h2>
        {note}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
