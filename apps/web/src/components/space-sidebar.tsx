'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { OPEN_SIDEBAR } from '@/components/header-nav';
import { Icon } from '@/components/icons';
import { cn } from '@/lib/utils';

/**
 * The left column of a space: beside the page on a wide screen, a drawer over
 * it on a narrow one. It is one element in both cases, so what was opened or
 * typed in it survives a resize.
 */
export function SpaceSidebar({
  title,
  closeLabel,
  head,
  children,
}: {
  title: string;
  closeLabel: string;
  head: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const [openedAt, setOpenedAt] = useState(pathname);
  const drawer = useRef<HTMLElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  // The ☰ of the bar asks for it: the button is there, the drawer is here.
  useEffect(() => {
    const onOpen = () => {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setOpenedAt(window.location.pathname);
      setOpen(true);
    };
    window.addEventListener(OPEN_SIDEBAR, onOpen);
    return () => window.removeEventListener(OPEN_SIDEBAR, onOpen);
  }, []);

  // Following a link leaves the drawer behind.
  if (open && openedAt !== pathname) setOpen(false);

  useEffect(() => {
    if (!open) return;
    const panel = drawer.current;
    const back = opener.current;
    panel?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !panel) return;
      if (event.key === 'Escape') {
        // A menu open inside the drawer takes the first Escape.
        if (!panel.querySelector('details[open]')) setOpen(false);
      } else if (event.key === 'Tab') {
        const stops = [...panel.querySelectorAll<HTMLElement>('a[href], button, input, summary')].filter(
          (element) => element.offsetParent !== null,
        );
        const first = stops[0];
        const last = stops.at(-1);
        const at = document.activeElement;
        if (event.shiftKey && (at === first || at === panel)) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && at === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    // Capture: the menu closes itself on the same Escape before this would look.
    document.addEventListener('keydown', onKeyDown, true);
    // Turned to landscape or widened: the column is back, the drawer is not needed.
    const wide = window.matchMedia('(min-width: 64rem)');
    const onWide = () => wide.matches && setOpen(false);
    wide.addEventListener('change', onWide);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      wide.removeEventListener('change', onWide);
      document.body.style.overflow = overflow;
      back?.focus();
    };
  }, [open]);

  return (
    <>
      {open ? <div aria-hidden className="fixed inset-0 z-40 bg-black/55 lg:hidden" onClick={() => setOpen(false)} /> : null}
      <aside
        ref={drawer}
        tabIndex={-1}
        role={open ? 'dialog' : undefined}
        aria-modal={open ? true : undefined}
        aria-label={title}
        className={cn(
          'min-w-0 flex-col gap-4 outline-none lg:sticky lg:top-0 lg:flex lg:max-h-dvh lg:self-start lg:px-6 lg:pb-4 lg:pt-6',
          open
            ? 'max-lg:fixed max-lg:inset-y-0 max-lg:left-0 max-lg:z-50 max-lg:flex max-lg:w-[min(22rem,90vw)] max-lg:border-r-2 max-lg:border-foreground max-lg:bg-background max-lg:p-4'
            : 'max-lg:hidden',
        )}
      >
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">{head}</div>
          <button
            type="button"
            aria-label={closeLabel}
            onClick={() => setOpen(false)}
            className="flex size-11 shrink-0 items-center justify-center hover:bg-secondary lg:hidden"
          >
            <Icon name="close" className="size-5" />
          </button>
        </div>
        <div data-tree-scroll className="tree-scroll grid min-h-0 auto-rows-max content-start gap-4 overflow-y-auto overscroll-contain">
          {children}
        </div>
      </aside>
    </>
  );
}
