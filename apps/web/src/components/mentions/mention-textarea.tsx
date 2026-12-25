'use client';

import { usePathname } from 'next/navigation';
import { useId, useImperativeHandle, useRef, useState } from 'react';
import type { ComponentProps, KeyboardEvent } from 'react';

import { loadMentionable, spaceOfPath } from './mentionable';
import { typingPanel } from '@/components/ui/menu';
import { cn } from '@/lib/utils';
import { MentionList } from './mention-list';
import { matchMentionable, mentionBeingTyped } from '@/lib/mentions/suggest';
import type { Mentionable } from '@/lib/mentions/suggest';

interface Offer {
  from: number;
  to: number;
  items: Mentionable[];
  index: number;
}

/** A text area that offers names after `@`. In every other way the text area it was given. */
export function MentionTextarea({
  ref,
  onKeyDown,
  onInput,
  onBlur,
  wrapClassName,
  ...props
}: ComponentProps<'textarea'> & { wrapClassName?: string }) {
  const listId = useId();
  const space = spaceOfPath(usePathname());
  const field = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => field.current!);
  const [offer, setOffer] = useState<Offer | null>(null);
  // Answers can come back out of order; only the newest keystroke's counts.
  const asked = useRef(0);

  async function look(): Promise<void> {
    const turn = (asked.current += 1);
    const element = field.current;
    const caret = element?.selectionStart ?? 0;
    const typed = element && space && !element.readOnly ? mentionBeingTyped(element.value, caret) : null;
    if (!typed || !space) {
      setOffer(null);
      return;
    }
    const items = matchMentionable(await loadMentionable(space), typed.query);
    if (asked.current !== turn) return;
    setOffer(items.length === 0 ? null : { from: typed.from, to: caret, items, index: 0 });
  }

  function choose(item: Mentionable): void {
    const element = field.current;
    if (!element || !offer) return;
    asked.current += 1;
    setOffer(null);
    // The `]` of a bracket typed by hand is part of what the name replaces.
    const end = element.value[offer.to] === ']' ? offer.to + 1 : offer.to;
    element.setRangeText(`${item.mention} `, offer.from, end, 'end');
    element.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (offer && !event.nativeEvent.isComposing) {
      const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
      const item = offer.items[offer.index];
      if (step !== 0) {
        event.preventDefault();
        setOffer({ ...offer, index: (offer.index + step + offer.items.length) % offer.items.length });
        return;
      }
      if ((event.key === 'Enter' || event.key === 'Tab') && item) {
        event.preventDefault();
        choose(item);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        asked.current += 1;
        setOffer(null);
        return;
      }
    }
    onKeyDown?.(event);
  }

  return (
    <div className={cn('relative', wrapClassName)}>
      <textarea
        {...props}
        ref={field}
        aria-autocomplete="list"
        aria-controls={offer ? listId : undefined}
        aria-activedescendant={offer ? `${listId}-${offer.index}` : undefined}
        onKeyDown={keyDown}
        onInput={(event) => {
          onInput?.(event);
          void look();
        }}
        onBlur={(event) => {
          asked.current += 1;
          setOffer(null);
          onBlur?.(event);
        }}
      />
      {offer ? (
        <div className={cn(typingPanel, 'absolute left-0 top-full z-50 mt-1 w-72 max-w-full')}>
          <MentionList
            id={listId}
            items={offer.items}
            index={offer.index}
            onChoose={choose}
            onHover={(index) => setOffer({ ...offer, index })}
          />
        </div>
      ) : null}
    </div>
  );
}
