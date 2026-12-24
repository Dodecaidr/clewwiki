'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import type { OutlineEntry } from '@/lib/pages/markdown';
import { Icon } from '@/components/icons';
import { cn } from '@/lib/utils';

/**
 * The headings of a page as links, folded above its text. The one being read is
 * marked in the margin.
 */
export function PageOutline({ entries }: { entries: OutlineEntry[] }) {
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
    <ul className="grid text-sm">
      {entries.map((entry) => (
        <li key={entry.id}>
          <a
            href={`#${entry.id}`}
            aria-current={entry.id === current ? 'location' : undefined}
            style={{ paddingInlineStart: `${0.75 + (entry.depth - top) * 0.75}rem` }}
            className={cn(
              'block border-l-2 py-1.5 [overflow-wrap:anywhere] hover:text-foreground max-sm:py-2.5',
              entry.id === current ? 'border-foreground font-semibold text-foreground' : 'border-border text-muted-foreground',
            )}
          >
            {entry.text}
          </a>
        </li>
      ))}
    </ul>
  );

  return (
    <details className="group border-y border-border">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-semibold">
          <Icon name="right" className="size-3.5 transition-transform group-open:rotate-90 motion-reduce:transition-none" />
          {t('outlineCount', { count: entries.length })}
        </summary>
        <nav aria-label={t('outline')} className="pb-3">
          {list}
        </nav>
    </details>
  );
}
