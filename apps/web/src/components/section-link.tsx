'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { cn } from '@/lib/utils';

/** One section of a space in the left column, marked while the reader is anywhere inside it. */
export function SectionLink({
  href,
  label,
  count = 0,
  countLabel,
}: {
  href: string;
  label: string;
  count?: number;
  /** The number in words, for whoever does not see it. */
  countLabel?: string;
}) {
  const pathname = usePathname() ?? '';
  const active = pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className="group flex min-h-8.5 items-center gap-1.5 text-sm max-lg:min-h-11"
    >
      <span
        className={cn(
          'min-w-0 truncate py-0.5',
          active
            ? 'font-semibold shadow-[0_2px_0_0_var(--foreground)]'
            : 'text-muted-foreground group-hover:text-foreground group-hover:underline group-hover:underline-offset-4',
        )}
      >
        {label}
      </span>
      {count > 0 ? (
        <span title={countLabel} className="font-bold tabular-nums text-destructive">
          <span aria-hidden>{count}</span>
          <span className="sr-only">{countLabel}</span>
        </span>
      ) : null}
    </Link>
  );
}
