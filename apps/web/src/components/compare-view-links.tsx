'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';

import { cn } from '@/lib/utils';
import { COMPARE_COOKIE, compareViews } from '@/lib/view/prefs';
import type { CompareView } from '@/lib/view/prefs';

/** How to show a comparison. Links, so each has an address; the last one is remembered. */
export function CompareViewLinks({ current, base }: { current: CompareView; base: string }) {
  const t = useTranslations('reviews');
  return (
    <nav
      aria-label={t('viewAs')}
      className="inline-flex overflow-hidden rounded-(--radius-base) border border-border text-sm"
    >
      {compareViews.map((view) => (
        <Link
          key={view}
          href={`${base}&view=${view}`}
          scroll={false}
          aria-current={view === current ? 'true' : undefined}
          onClick={() => {
            document.cookie = `${COMPARE_COOKIE}=${view}; path=/; max-age=31536000; samesite=lax`;
          }}
          className={cn(
            'px-3 py-1.5',
            // Two columns need the width; a narrow window shows one instead.
            view === 'columns' && 'hidden lg:block',
            view === current
              ? 'bg-secondary font-medium text-foreground'
              : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
          )}
        >
          {t(`view_${view}`)}
        </Link>
      ))}
    </nav>
  );
}
