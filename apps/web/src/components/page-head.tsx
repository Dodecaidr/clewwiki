import type { ReactNode } from 'react';

import { Breadcrumbs } from '@/components/breadcrumbs';
import type { Crumb } from '@/components/breadcrumbs';
import { cn } from '@/lib/utils';

/** The size of a title by its length: a long one in the largest size would fill the screen. */
export function titleSize(title: string): 'h1l' | 'h1m' | 'h1s' {
  const length = [...title].length;
  return length <= 20 ? 'h1l' : length <= 32 ? 'h1m' : 'h1s';
}

/** The row above a title: where the page is, and what can be done with it. */
export function PageTop({
  crumbs,
  crumbsLabel,
  actions,
  stacked = false,
}: {
  crumbs?: Crumb[];
  crumbsLabel?: string;
  actions?: ReactNode;
  /** The actions take a row of their own on a phone: there are too many to stand beside the way back. */
  stacked?: boolean;
}) {
  if (!crumbs?.length && !actions) return null;
  return (
    <div className={cn('mb-6 flex min-h-10 items-center gap-x-6 gap-y-3 max-sm:mb-4 sm:flex-wrap', stacked && 'max-sm:flex-col max-sm:items-start')}>
      {crumbs?.length ? <Breadcrumbs label={crumbsLabel ?? ''} items={crumbs} /> : null}
      {actions ? <div className={cn('ml-auto flex items-center justify-end gap-2 sm:flex-wrap', stacked && 'max-sm:ml-0 max-sm:flex-wrap max-sm:justify-start')}>{actions}</div> : null}
    </div>
  );
}

/** How a screen opens: the way to it, its actions, its name and a line about it. */
export function PageHead({
  title,
  size,
  crumbs,
  crumbsLabel,
  actions,
  stacked,
  lead,
  children,
  className,
}: {
  title: string;
  size?: 'h1l' | 'h1m' | 'h1s';
  /** The way here; the last one is the page itself and is not repeated above its title. */
  crumbs?: Crumb[];
  crumbsLabel?: string;
  actions?: ReactNode;
  stacked?: boolean;
  lead?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn('mb-8 max-sm:mb-6 [.grid>&]:mb-2', className)}>
      <PageTop crumbs={crumbs} crumbsLabel={crumbsLabel} actions={actions} stacked={stacked} />
      <h1 className={size ?? titleSize(title)}>{title}</h1>
      {lead ? <div className="mt-6 max-w-[44rem] text-lg leading-normal max-sm:mt-4">{lead}</div> : null}
      {children}
    </header>
  );
}
