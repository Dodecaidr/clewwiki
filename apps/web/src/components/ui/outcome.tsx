'use client';

import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

/**
 * What came of an action, where it may be off the screen or the button that was
 * pressed is gone: it takes the focus, so it is seen and read out. `at` is
 * anything that changes with each result; falsy while there is none.
 */
export function Outcome({
  at,
  param,
  className,
  children,
}: {
  at: unknown;
  /** The part of the address that brought the news: taken out, so that a reload does not tell it again. */
  param?: string;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!at) return;
    ref.current?.focus();
    if (param === undefined) return;
    const url = new URL(window.location.href);
    url.searchParams.delete(param);
    window.history.replaceState(window.history.state, '', url);
  }, [at, param]);
  return at ? (
    <div ref={ref} tabIndex={-1} className={className}>
      {children}
    </div>
  ) : null;
}
