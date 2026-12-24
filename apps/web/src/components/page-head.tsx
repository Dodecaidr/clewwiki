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
}: {
  crumbs?: Crumb[];
  crumbsLabel?: string;
  actions?: ReactNode;
}) {
  if (!crumbs?.length && !actions) return null;
  return (
    <div className="mb-6 flex min-h-10 flex-wrap items-center gap-x-6 gap-y-3 max-sm:mb-4">
      {crumbs?.length ? <Breadcrumbs label={crumbsLabel ?? ''} items={crumbs} /> : null}
      {actions ? <div className="ml-auto flex items-center justify-end gap-2 sm:flex-wrap">{actions}</div> : null}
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
  lead?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  // The actions stand on the line of the title, or of the way here when there is
  // one; on a phone always under the title, where there is room for their words.
  const row = actions ? <div className="flex flex-wrap items-center gap-2 max-sm:order-1 sm:ml-auto sm:justify-end">{actions}</div> : null;
  const heading = <h1 className={size ?? titleSize(title)}>{title}</h1>;
  return (
    <header className={cn('mb-8 max-sm:mb-6 [.grid>&]:mb-2', className)}>
      {crumbs?.length ? (
        <div className="max-sm:flex max-sm:flex-col max-sm:gap-4">
          <div className="mb-6 flex min-h-10 flex-wrap items-center gap-x-6 gap-y-3 max-sm:contents">
            <Breadcrumbs label={crumbsLabel ?? ''} items={crumbs} />
            {row}
          </div>
          {heading}
        </div>
      ) : row ? (
        <div className="flex flex-wrap items-end gap-x-6 gap-y-4 max-sm:flex-col max-sm:items-start">
          {heading}
          {row}
        </div>
      ) : (
        heading
      )}
      {lead ? <div className="mt-6 max-w-[44rem] text-lg leading-normal max-sm:mt-4">{lead}</div> : null}
      {children}
    </header>
  );
}
