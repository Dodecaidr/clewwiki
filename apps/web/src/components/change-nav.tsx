'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';

/** Steps through the elements marked `data-change` below it. */
export function ChangeNav({ count }: { count: number }) {
  const t = useTranslations('reviews');
  const [index, setIndex] = useState(-1);
  const current = useRef<HTMLElement | null>(null);

  useEffect(() => () => current.current?.classList.remove('change-current'), []);

  const go = (step: 1 | -1) => {
    // Two layouts of one comparison may be in the page; only one is displayed.
    const marks = [...document.querySelectorAll<HTMLElement>('[data-change]')].filter(
      (mark) => mark.getClientRects().length > 0,
    );
    if (marks.length === 0) return;
    const at = current.current ? marks.indexOf(current.current) : -1;
    const next = at === -1 ? (step === 1 ? 0 : marks.length - 1) : (at + step + marks.length) % marks.length;
    const target = marks[next]!;
    current.current?.classList.remove('change-current');
    target.classList.add('change-current');
    current.current = target;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
    setIndex(next);
  };

  return (
    <span className="inline-flex items-center gap-2 text-sm">
      <span aria-live="polite" className="tabular-nums">
        {index < 0 ? t('changeCount', { count }) : t('changePosition', { index: index + 1, count })}
      </span>
      <Button size="sm" variant="outline" aria-label={t('previousChange')} title={t('previousChange')} onClick={() => go(-1)}>
        <span aria-hidden>↑</span>
      </Button>
      <Button size="sm" variant="outline" aria-label={t('nextChange')} title={t('nextChange')} onClick={() => go(1)}>
        <span aria-hidden>↓</span>
      </Button>
    </span>
  );
}
