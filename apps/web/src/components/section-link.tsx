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
  tone = 'plain',
}: {
  href: string;
  label: string;
  count?: number;
  /** The number in words, for whoever does not see it. */
  countLabel?: string;
  tone?: 'plain' | 'warning';
}) {
  const pathname = usePathname() ?? '';
  const active = pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex items-center justify-between gap-2 rounded-(--radius-base) px-2 py-1 font-medium hover:bg-secondary max-lg:min-h-11',
        active && 'bg-secondary',
      )}
    >
      <span>{label}</span>
      {count > 0 ? (
        <span
          title={countLabel}
          className={cn('rounded-full border px-1.5 text-xs font-medium tabular-nums', tone === 'warning' ? 'border-warning' : 'border-primary')}
        >
          <span aria-hidden>{count}</span>
          <span className="sr-only">{countLabel}</span>
        </span>
      ) : null}
    </Link>
  );
}
