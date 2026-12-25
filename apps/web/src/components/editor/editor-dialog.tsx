'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * A modal dialog for the editor, on the native `<dialog>` element: focus is
 * trapped and restored, Escape closes it and the page behind is inert, all by
 * the browser.
 *
 * It is rendered into `document.body` rather than where it is used. The editor
 * lives inside the page form, and a text field inside a form submits that form
 * when Enter is pressed — a chart label is not a reason to save the page.
 */
export function EditorDialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  changed = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'md' | 'lg';
  /** Something typed here would be lost: Escape asks first. */
  changed?: boolean;
}) {
  const t = useTranslations('editor');
  const [asking, setAsking] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  // The browser gives the focus back when a dialog closes, but not when it is
  // taken off the page while open, which is how most of them end here.
  useLayoutEffect(() => {
    if (!open) return;
    const before = document.activeElement;
    return () => {
      setTimeout(() => {
        const lost = document.activeElement === null || document.activeElement === document.body;
        if (lost && before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
      });
    };
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(event) => {
        event.preventDefault();
        if (changed && !asking) setAsking(true);
        else if (asking) setAsking(false);
        else onClose();
      }}
      className={cn(
        'm-auto max-h-[92vh] w-[calc(100vw-2.5rem)] overflow-hidden border-2 border-foreground bg-background p-0 text-foreground',
        'backdrop:bg-black/55',
        size === 'lg' ? 'max-w-5xl' : 'max-w-[38.5rem]',
      )}
    >
      {open ? (
        <div className="grid max-h-[92vh] grid-rows-[auto_1fr] auto-rows-auto">
          <header className="grid gap-2 px-7 pb-3 pt-6 max-sm:px-5">
            <h2 id={titleId} className="text-2xl font-bold leading-tight tracking-tight">
              {title}
            </h2>
            {description ? <div className="text-sm text-muted-foreground">{description}</div> : null}
          </header>
          <div className="overflow-y-auto px-7 py-1 max-sm:px-5">{children}</div>
          {asking ? (
            <div role="alert" className="mx-7 mt-3 flex flex-wrap items-center gap-2 border-2 border-foreground py-1.5 pr-1.5 pl-4 max-sm:mx-5">
              <p className="min-w-0 flex-1">{t('dialogAsk')}</p>
              <Button size="sm" variant="outline" autoFocus onClick={() => setAsking(false)}>
                {t('dialogStay')}
              </Button>
              <Button size="sm" variant="ghost" className="text-destructive" onClick={onClose}>
                {t('dialogDrop')}
              </Button>
            </div>
          ) : null}
          {footer ? (
            <footer className="flex flex-wrap items-center gap-2 px-7 pb-6 pt-5 max-sm:px-5 max-sm:*:flex-1">
              {footer}
            </footer>
          ) : null}
        </div>
      ) : null}
    </dialog>,
    document.body,
  );
}
