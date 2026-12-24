import { useEffect } from 'react';

/**
 * Tells the text field about the list open beside it. The focus stays in the
 * text, so this is how a screen reader learns of the list and the entry chosen.
 */
export function usePopupAria(field: HTMLElement | null, listId: string, activeId: string | null): void {
  useEffect(() => {
    if (!field || activeId === null) return;
    field.setAttribute('aria-controls', listId);
    field.setAttribute('aria-activedescendant', activeId);
    return () => {
      field.removeAttribute('aria-controls');
      field.removeAttribute('aria-activedescendant');
    };
  }, [field, listId, activeId]);
}
