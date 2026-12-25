'use client';

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { useKeyboardInset, useNarrow } from './use-narrow';
import { cn } from '@/lib/utils';

/** What a panel hangs on: looked up again whenever the page moves under it. */
export type Anchor = () => DOMRect | null;

export const anchorTo =
  (element: Element | null): Anchor =>
  () =>
    element?.isConnected ? element.getBoundingClientRect() : null;

const GAP = 6;
const EDGE = 8;
/** The tools a phone keeps at the bottom edge: a sheet opens above them. */
const TOOLS_HEIGHT = 52;
const ITEMS = '[role^="menuitem"]:not(:disabled)';

/**
 * A menu or a small form over the page, hung on the place it is about. On a
 * phone it comes up from the bottom edge, over the keyboard.
 *
 * It lives in the page's body: inside the page form, Enter in a field would
 * publish the page, and a panel would be cut off by whatever scrolls.
 */
export function FloatingPanel({
  anchor,
  label,
  role = 'dialog',
  width,
  onClose,
  passive = false,
  sheet = true,
  className,
  children,
}: {
  anchor: Anchor;
  label: string;
  role?: 'dialog' | 'menu' | 'presentation';
  /** In pixels, on a screen that has them. */
  width: number;
  onClose: () => void;
  /** Leaves the focus where it is: what is typed goes on into the text. */
  passive?: boolean;
  /** False for a panel that stays by its place on a phone as well. */
  sheet?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const narrow = useNarrow();
  const inset = useKeyboardInset();
  const asSheet = sheet && narrow;
  const [place, setPlace] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
  const close = useEffectEvent(onClose);

  const lay = useEffectEvent(() => {
    const element = ref.current;
    const rect = anchor();
    if (!element || !rect || asSheet) return;
    const below = window.innerHeight - rect.bottom - GAP - EDGE;
    // Never over the bars at the top: what they say is about the text being written.
    const bars = document.querySelector('.editor-bar')?.getBoundingClientRect().bottom ?? 0;
    const above = rect.top - GAP - Math.max(EDGE, bars);
    const height = element.scrollHeight + 4;
    const up = height > below && above > below;
    const maxHeight = Math.max(120, up ? above : below);
    const next = {
      left: Math.max(EDGE, Math.min(rect.left, window.innerWidth - Math.min(width, window.innerWidth - 2 * EDGE) - EDGE)),
      top: up ? rect.top - GAP - Math.min(height, maxHeight) : rect.bottom + GAP,
      maxHeight,
    };
    setPlace((before) => (before && before.left === next.left && before.top === next.top && before.maxHeight === next.maxHeight ? before : next));
  });

  // After every render: what is inside may have grown.
  useLayoutEffect(() => {
    lay();
  });

  useEffect(() => {
    const moved = () => lay();
    window.addEventListener('scroll', moved, true);
    window.addEventListener('resize', moved);
    return () => {
      window.removeEventListener('scroll', moved, true);
      window.removeEventListener('resize', moved);
    };
  }, []);

  useEffect(() => {
    if (passive) return;
    const element = ref.current;
    element?.querySelector<HTMLElement>(`[data-first], ${ITEMS}, input, button`)?.focus({ preventScroll: true });
    const pressed = (event: PointerEvent) => {
      if (event.target instanceof Node && !element?.contains(event.target)) close();
    };
    document.addEventListener('pointerdown', pressed, true);
    return () => document.removeEventListener('pointerdown', pressed, true);
  }, [passive]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' || (role === 'menu' && event.key === 'Tab')) {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (role !== 'menu') return;
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>(ITEMS)];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[event.key];
    if (next === undefined || items.length === 0) return;
    event.preventDefault();
    items[(next + items.length) % items.length]?.focus();
  };

  return createPortal(
    <div
      ref={ref}
      role={role}
      aria-label={role === 'presentation' ? undefined : label}
      onKeyDown={passive ? undefined : onKeyDown}
      className={cn(
        'z-50 overflow-y-auto overscroll-contain border-foreground bg-background text-base text-foreground',
        asSheet ? 'fixed inset-x-0 max-h-[min(27rem,60dvh)] border-t-2 pb-2' : 'fixed max-w-[calc(100vw-1rem)] border-2',
        className,
      )}
      style={
        asSheet
          ? { bottom: inset + (typeof document !== 'undefined' && document.querySelector('[data-docked]') ? TOOLS_HEIGHT : 0) }
          : { width, left: place?.left ?? 0, top: place?.top ?? 0, maxHeight: place?.maxHeight, opacity: place ? undefined : 0 }
      }
    >
      {children}
    </div>,
    document.body,
  );
}
