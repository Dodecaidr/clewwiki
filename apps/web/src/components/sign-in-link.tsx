'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { buttonVariants } from '@/components/ui/button';

/**
 * "Sign in" in the header. Absent on the sign-in page itself, where a click
 * would lead to the page already open and look like a button that is broken.
 * It asks the browser for the path because the header belongs to the layout,
 * which is not rendered again on the way from one page to the next.
 */
export function SignInLink({ label }: { label: string }) {
  if (usePathname() === '/login') return null;
  return (
    <Link href="/login" className={buttonVariants({ size: 'sm' })}>
      {label}
    </Link>
  );
}
