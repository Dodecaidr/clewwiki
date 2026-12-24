'use client';

import { useTranslations } from 'next-intl';

import type { Mentionable } from '@/lib/mentions/suggest';
import { cn } from '@/lib/utils';

/** The names offered while one is typed. Focus stays in the text; the text's field points here. */
export function MentionList({
  id,
  items,
  index,
  onChoose,
  onHover,
}: {
  id: string;
  items: Mentionable[];
  index: number;
  onChoose: (item: Mentionable) => void;
  onHover: (index: number) => void;
}) {
  const t = useTranslations('mentions');
  return (
    <ul id={id} role="listbox" aria-label={t('listLabel')} className="max-h-64 overflow-y-auto">
      {items.map((item, position) => (
        <li
          key={`${item.type}:${item.id}`}
          id={`${id}-${position}`}
          role="option"
          aria-selected={position === index}
          className={cn(
            'flex cursor-pointer items-center justify-between gap-3 px-3 py-1 min-h-9 max-lg:min-h-11',
            position === index && 'bg-foreground text-background',
          )}
          onMouseEnter={() => onHover(position)}
          onMouseDown={(event) => {
            // The caret stays where the name goes.
            event.preventDefault();
            onChoose(item);
          }}
        >
          <span className="min-w-0 truncate">{item.name}</span>
          <span className={cn('shrink-0 text-sm', position !== index && 'text-muted-foreground')}>{t(item.type === 'agent' ? 'agent' : 'person')}</span>
        </li>
      ))}
    </ul>
  );
}
