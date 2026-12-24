'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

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
      <nav aria-label={label} className="tabs border-b border-foreground text-base">
        {[
          { ...wiki, active: !inFiles },
          { ...files, active: inFiles },
        ].map((section) => (
          <Link
            key={section.href}
            href={section.href}
            aria-current={section.active ? 'true' : undefined}
          >
            {section.label}
          </Link>
        ))}
      </nav>
      {inFiles ? files.content : wiki.content}
    </>
  );
}
