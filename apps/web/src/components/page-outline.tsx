'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import type { OutlineEntry } from '@/lib/pages/markdown';
import { cn } from '@/lib/utils';

/**
 * The headings of a page as links: beside the text where there is room, folded
 * above it where there is not. The one being read is marked in the margin.
 */
export function PageOutline({ entries, className }: { entries: OutlineEntry[]; className?: string }) {
  const t = useTranslations('pages');
  const [current, setCurrent] = useState<string | null>(null);

  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      let last: string | null = null;
      for (const entry of entries) {
        const heading = document.getElementById(entry.id);
        if (!heading || heading.getBoundingClientRect().top > window.innerHeight * 0.25) break;
        last = entry.id;
      }
      setCurrent(last);
    };
    const onScroll = () => {
      if (frame === 0) frame = requestAnimationFrame(read);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, [entries]);

  const top = Math.min(...entries.map((entry) => entry.depth));
  const list = (
    <ul className="grid gap-0.5 text-sm">
      {entries.map((entry) => (
        <li key={entry.id}>
          <a
            href={`#${entry.id}`}
            aria-current={entry.id === current ? 'location' : undefined}
            style={{ paddingInlineStart: `${0.75 + (entry.depth - top) * 0.75}rem` }}
            className={cn(
              'block border-l-2 py-1 [overflow-wrap:anywhere] hover:text-foreground max-xl:py-2.5',
              entry.id === current ? 'border-primary text-foreground' : 'border-border text-muted-foreground',
            )}
          >
            {entry.text}
          </a>
        </li>
      ))}
    </ul>
  );

  return (
    <>
      <details className="rounded-(--radius-base) border border-border px-4 py-3 xl:hidden">
        <summary className="cursor-pointer text-sm font-medium">{t('outlineCount', { count: entries.length })}</summary>
        <nav aria-label={t('outline')} className="mt-2">
          {list}
        </nav>
      </details>
      <nav
        aria-label={t('outline')}
        className={cn('sticky top-6 grid max-h-[calc(100dvh-3rem)] gap-2 self-start overflow-y-auto max-xl:hidden', className)}
      >
        <p className="text-xs font-medium text-muted-foreground">{t('outline')}</p>
        {list}
      </nav>
    </>
  );
}
