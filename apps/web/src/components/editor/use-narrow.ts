'use client';

import { useSyncExternalStore } from 'react';

function watch(query: string) {
  return {
    subscribe: (changed: () => void): (() => void) => {
      const media = window.matchMedia(query);
      media.addEventListener('change', changed);
      return () => media.removeEventListener('change', changed);
    },
    current: (): boolean => window.matchMedia(query).matches,
  };
}

const narrow = watch('(max-width: 39.99rem)');
/** In the size of the letters as they are: a media query only knows the size the browser starts from. */
const wide = {
  subscribe: (changed: () => void): (() => void) => {
    window.addEventListener('resize', changed);
    return () => window.removeEventListener('resize', changed);
  },
  current: (): boolean => window.innerWidth >= 64 * parseFloat(getComputedStyle(document.documentElement).fontSize),
};

/** A phone held upright: menus come from below, and the tools stand over the keyboard. */
export const useNarrow = (): boolean => useSyncExternalStore(narrow.subscribe, narrow.current, () => false);

/** Room in the bar for the note about the change. */
export const useWide = (): boolean => useSyncExternalStore(wide.subscribe, wide.current, () => true);

const inset = {
  subscribe: (changed: () => void): (() => void) => {
    const view = window.visualViewport;
    view?.addEventListener('resize', changed);
    view?.addEventListener('scroll', changed);
    return () => {
      view?.removeEventListener('resize', changed);
      view?.removeEventListener('scroll', changed);
    };
  },
  current: (): number => {
    const view = window.visualViewport;
    return view ? Math.max(0, Math.round(window.innerHeight - view.height - view.offsetTop)) : 0;
  },
};

/** How much of the bottom of the window the phone's keyboard covers, in pixels. */
export const useKeyboardInset = (): number => useSyncExternalStore(inset.subscribe, inset.current, () => 0);
