'use client';

import { useTranslations } from 'next-intl';
import { createContext, useContext } from 'react';

import { Button } from '@/components/ui/button';
import type { DraftField } from '@/components/editor/collab/initial-state';

/** A text that was set aside, as the editor takes it back. */
export interface KeptText {
  id: string;
  before: string;
  after: string;
  fields: Partial<Record<DraftField, string>>;
}

export interface TakesBack {
  /** What the page says now, as far as the editor knows; null while nothing can be put into it. */
  over: string | null;
  take: (text: KeptText) => void;
}

/** The editor under the texts, for the buttons beside them. */
export const TakesBackContext = createContext<TakesBack>({ over: null, take: () => undefined });

/** Puts a text back where the page is still what it was typed over, and compares the two where it is not. */
export function ReturnTextButton({ text }: { text: KeptText }) {
  const t = useTranslations('editor');
  const { over, take } = useContext(TakesBackContext);
  return (
    <Button type="button" size="sm" variant="outline" disabled={over === null} onClick={() => take(text)}>
      {t(over === null || over === text.before ? 'draftReturn' : 'unsavedCompare')}
    </Button>
  );
}
