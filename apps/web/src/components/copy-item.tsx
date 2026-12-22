'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { menuItem } from '@/components/ui/menu';

/** A menu item that copies something. An address on this site is made whole. */
export function CopyItem({ label, value, link = value.startsWith('/spaces/') }: { label: string; value: string; link?: boolean }) {
  const t = useTranslations('common');
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');

  async function copy(kind: 'link' | 'text') {
    try {
      await navigator.clipboard.writeText(kind === 'link' ? new URL(value, window.location.origin).href : value);
      setState('copied');
    } catch {
      // Refused, or a plain http:// instance, where browsers offer no clipboard.
      setState('failed');
    }
    window.setTimeout(() => setState('idle'), 2500);
  }

  return (
    <button type="button" className={menuItem} onClick={() => void copy(link ? 'link' : 'text')}>
      {label}
      <span role="status" className="ml-auto text-xs text-muted-foreground">
        {state === 'copied' ? t('copied') : state === 'failed' ? t('copyFailed') : ''}
      </span>
    </button>
  );
}
