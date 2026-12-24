'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';

const TURN = 10;

/**
 * The first part of the thread: from the page's row in the tree to the line
 * that runs down the page.
 *
 * The two are drawn by different parts of the screen and move apart — the
 * column stays while the page scrolls, and scrolls on its own — so this is
 * measured. Where there is no row to start from (the drawer is closed, the
 * branch is folded, the row is scrolled away) there is no line.
 */
export function ThreadLink() {
  const svg = useRef<SVGSVGElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    const line = svg.current;
    const shell = line?.parentElement;
    const path = line?.querySelector('path');
    if (!line || !shell || !path) return;

    let frame = 0;
    const draw = () => {
      frame = 0;
      const row = shell.querySelector<HTMLElement>('aside li [aria-current="page"]')?.closest('li')?.firstElementChild;
      const scroller = shell.querySelector<HTMLElement>('[data-tree-scroll]');
      const thread = shell.querySelector<HTMLElement>('.thread');
      const title = thread?.querySelector<HTMLElement>('.page-title > .knot');
      const from = row?.getBoundingClientRect();
      const box = scroller?.getBoundingClientRect();
      if (!from || !box || !thread || !title || from.width === 0 || getComputedStyle(shell).gridTemplateColumns.split(' ').length < 2) {
        path.setAttribute('d', '');
        return;
      }
      const origin = shell.getBoundingClientRect();
      const y = Math.round(from.top + from.height / 2 - origin.top);
      if (y + origin.top < box.top || y + origin.top > box.bottom) {
        path.setAttribute('d', '');
        return;
      }
      const knot = title.getBoundingClientRect();
      const x = Math.round(knot.left + knot.width / 2 - origin.left);
      const top = Math.round(knot.top + knot.height / 2 - origin.top);
      const bottom = Math.round(thread.getBoundingClientRect().bottom - origin.top);
      const start = Math.round(from.right - origin.left);
      const up = y - TURN >= top;
      const turn = `M${start} ${y}H${x - TURN}Q${x} ${y} ${x} ${y + (up ? -TURN : TURN)}`;
      // Beside a page shorter than the tree the line has to be led to the page.
      path.setAttribute('d', y < top ? `${turn}V${top}` : y > bottom ? `${turn}V${bottom}` : turn);
    };
    const later = () => {
      if (frame === 0) frame = requestAnimationFrame(draw);
    };

    draw();
    const sizes = new ResizeObserver(later);
    for (const element of shell.querySelectorAll('.thread, [data-tree-scroll] > *, [data-tree-scroll]')) sizes.observe(element);
    sizes.observe(shell);
    // Capture: the column's own scrolling does not bubble.
    document.addEventListener('scroll', later, { capture: true, passive: true });
    return () => {
      sizes.disconnect();
      document.removeEventListener('scroll', later, { capture: true });
      cancelAnimationFrame(frame);
    };
  }, [pathname]);

  return (
    <svg ref={svg} aria-hidden className="pointer-events-none absolute inset-0 hidden size-full overflow-visible lg:block">
      <path fill="none" stroke="var(--destructive)" strokeWidth="2" />
    </svg>
  );
}
