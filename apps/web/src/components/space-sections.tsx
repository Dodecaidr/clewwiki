'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

/**
 * The two halves of a space: what is written and what is stored. The column
 * below them belongs to whichever the reader is in.
 */
export function SpaceSections({
  label,
  wiki,
  files,
}: {
  label: string;
  wiki: { label: string; href: string; content: ReactNode };
  files: { label: string; href: string; content: ReactNode };
}) {
  const pathname = usePathname() ?? '';
  const inFiles = /^\/spaces\/[^/]+\/files(?:\/|$)/.test(pathname);
  return (
    <>
      <nav aria-label={label} className="grid grid-cols-2 gap-1 rounded-(--radius-base) bg-secondary p-1 text-sm">
        {[
          { ...wiki, active: !inFiles },
          { ...files, active: inFiles },
        ].map((section) => (
          <Link
            key={section.href}
            href={section.href}
            aria-current={section.active ? 'true' : undefined}
            className={cn(
              'flex min-h-7 items-center justify-center rounded-(--radius-base) px-2 max-lg:min-h-10',
              section.active ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {section.label}
          </Link>
        ))}
      </nav>
      {inFiles ? files.content : wiki.content}
    </>
  );
}
