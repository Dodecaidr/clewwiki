'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { menuItem } from '@/components/ui/menu';

/** A menu item that copies something. An address on this site is made whole. */
export function CopyItem({
  label,
  value,
  link = value.startsWith('/spaces/'),
  button = false,
}: {
  label: string;
  value: string;
  link?: boolean;
  /** Stands by itself, not in a menu: the answer takes the place of the label. */
  button?: boolean;
}) {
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

  const answer = state === 'copied' ? t('copied') : state === 'failed' ? t('copyFailed') : '';

  if (button)
    return (
      <Button variant="outline" size="sm" onClick={() => void copy(link ? 'link' : 'text')}>
        <span role="status">{answer}</span>
        {answer ? null : label}
      </Button>
    );

  return (
    <button type="button" className={menuItem} onClick={() => void copy(link ? 'link' : 'text')}>
      {label}
      <span role="status" className="ml-auto text-sm text-muted-foreground">
        {answer}
      </span>
    </button>
  );
}
