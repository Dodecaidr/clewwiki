'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { cn } from '@/lib/utils';

/**
 * A block of text with a Copy button.
 *
 * Falls back to selecting the text when the clipboard API is unavailable (an
 * instance served over plain HTTP from a non-local address is not a secure
 * context), so the reader can still copy it by hand.
 */
export function CopyBlock({
  code,
  label,
  className,
  wrap = false,
}: {
  code: string;
  label?: string;
  className?: string;
  wrap?: boolean;
}) {
  const t = useTranslations('common');
  const [copied, setCopied] = useState(false);
  const pre = useRef<HTMLPreElement>(null);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const selectText = () => {
    const node = pre.current;
    if (!node) return;
    const range = document.createRange();
    range.selectNodeContents(node);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      selectText();
    }
  };

  return (
    <div className={cn('grid grid-cols-1 gap-1.5', className)}>
      {label ? <span className="text-sm font-semibold">{label}</span> : null}
      <div className="flex border border-foreground max-sm:flex-col">
        <pre
          ref={pre}
          // The text is scrolled sideways when it is not wrapped, so the keyboard has to reach it.
          tabIndex={wrap ? undefined : 0}
          className={cn(
            'min-w-0 flex-1 overflow-x-auto px-3 py-3 font-mono text-sm leading-relaxed',
            wrap ? 'whitespace-pre-wrap [overflow-wrap:anywhere]' : 'whitespace-pre',
          )}
        >
          {code}
        </pre>
        <button
          type="button"
          onClick={() => void copy()}
          className="min-h-11 min-w-28 shrink-0 cursor-pointer border-foreground px-4 text-sm font-semibold hover:bg-secondary max-sm:border-t sm:border-l"
        >
          {copied ? t('copied') : t('copy')}
        </button>
      </div>
      <span aria-live="polite" className="sr-only">
        {copied ? t('copied') : ''}
      </span>
    </div>
  );
}
