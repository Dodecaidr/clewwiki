'use client';

import { useEffect, useEffectEvent } from 'react';

/**
 * Asks before leaving a form with unsaved changes: on reload or closing the
 * tab through the browser's own prompt, and on following a link inside the
 * application by handing its address to `onLeave`, which asks in a dialog.
 * Links are caught in the capture phase, ahead of the router, so the
 * navigation is cancelled before it starts. `kept` says that the changes outlive
 * the tab: then closing it is nobody's loss, and the browser does not ask.
 */
export function useUnsavedChangesGuard(active: boolean, onLeave: (href: string) => void, kept = false): void {
  const ask = useEffectEvent(onLeave);
  useEffect(() => {
    if (!active) return;

    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Some browsers still need a return value to show the prompt.
      event.returnValue = '';
    };

    const click = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.('a[href]');
      if (!(anchor instanceof HTMLAnchorElement)) return;
      // A link in the text being written is text: a click puts the caret in it.
      if (anchor.closest('[contenteditable="true"]')) return;
      if (anchor.target && anchor.target !== '_self') return;
      if (anchor.hasAttribute('download')) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      event.preventDefault();
      event.stopPropagation();
      ask(`${url.pathname}${url.search}${url.hash}`);
    };

    if (!kept) window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('click', click, true);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('click', click, true);
    };
  }, [active, kept]);
}
