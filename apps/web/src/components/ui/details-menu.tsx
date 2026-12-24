'use client';

import { useEffect, useRef } from 'react';
import type { ComponentProps } from 'react';

/**
 * A `<details>` used as a menu.
 *
 * The browser opens and closes `<details>` only through its summary, which is
 * right for a disclosure and wrong for a menu drawn over the page: it stayed
 * open while the reader worked elsewhere. This one also closes on a press
 * outside it, on Escape, when focus leaves it, and when a link in it is
 * followed. It still opens without script.
 */
export function DetailsMenu({ children, ...props }: ComponentProps<'details'>) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    const isInside = (target: EventTarget | null) => target instanceof Node && menu.contains(target);

    // Capture phase, so a handler that stops propagation cannot keep it open.
    const onPointerDown = (event: PointerEvent) => {
      if (menu.open && !isInside(event.target)) menu.open = false;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !menu.open) return;
      const hadFocus = menu.contains(document.activeElement);
      menu.open = false;
      if (hadFocus) menu.querySelector('summary')?.focus();
    };
    const onFocusOut = (event: FocusEvent) => {
      // No related target means the window lost focus or nothing took it.
      if (event.relatedTarget && !isInside(event.relatedTarget)) menu.open = false;
    };
    const onClick = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest('a')) menu.open = false;
    };

    // What hangs on a button near one edge may cross the other on a narrow screen.
    const onToggle = () => {
      const panel = menu.lastElementChild;
      if (!menu.open || !(panel instanceof HTMLElement) || panel.tagName === 'SUMMARY') return;
      panel.style.translate = '';
      const { left, right } = panel.getBoundingClientRect();
      const edge = document.documentElement.clientWidth - 8;
      const shift = left < 8 ? 8 - left : right > edge ? Math.max(edge - right, 8 - left) : 0;
      if (shift !== 0) panel.style.translate = `${shift}px`;
    };

    menu.addEventListener('toggle', onToggle);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    menu.addEventListener('focusout', onFocusOut);
    menu.addEventListener('click', onClick);
    return () => {
      menu.removeEventListener('toggle', onToggle);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
      menu.removeEventListener('focusout', onFocusOut);
      menu.removeEventListener('click', onClick);
    };
  }, []);

  return (
    <details ref={ref} {...props}>
      {children}
    </details>
  );
}
