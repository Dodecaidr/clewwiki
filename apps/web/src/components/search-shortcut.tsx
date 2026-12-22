'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useSyncExternalStore } from 'react';

const never = () => () => {};
const isApple = () => /mac|iphone|ipad/i.test(navigator.platform);

/**
 * Ctrl+K, or Cmd+K on a Mac, goes to the search box from anywhere, and says so
 * inside the box. Inside the editor the same keys make a link, and that wins:
 * the editor handles the event first and it arrives here already taken.
 */
export function SearchShortcut() {
  const router = useRouter();
  const apple = useSyncExternalStore(never, isApple, () => null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const wanted = isApple() ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
      if (!wanted || event.shiftKey || event.altKey || event.code !== 'KeyK') return;
      if (event.defaultPrevented) return;
      if (event.target instanceof Element && event.target.closest('[contenteditable="true"]')) return;
      event.preventDefault();
      const box = [...document.querySelectorAll<HTMLInputElement>('#q, #site-search')].find(
        (input) => input.offsetParent !== null,
      );
      if (box) {
        box.focus();
        box.select();
      } else {
        router.push('/search');
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [router]);

  return apple === null ? null : (
    <kbd
      aria-hidden
      className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 rounded border border-border px-1 font-sans text-[10px] text-muted-foreground lg:block"
    >
      {apple ? '⌘K' : 'Ctrl K'}
    </kbd>
  );
}
