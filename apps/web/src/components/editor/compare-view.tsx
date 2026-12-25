'use client';

import { diffWords } from '@clewwiki/content/diff';
import { useTranslations } from 'next-intl';
import { useId, useMemo, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';

import type { DraftField } from './collab/initial-state';
import type { MarkdownStore } from './collab/use-session';
import { chosenText, compareTexts } from './compare';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type Side = 'mine' | 'theirs';
type FieldChoices = Partial<Record<DraftField, string>>;

const FIELD_LABELS = { title: 'title', segment: 'segment', parentId: 'compareSection', kind: 'kind', summary: 'summary' } as const;

/** Two versions of a page that were written at once, and which of them each place keeps. */
export function CompareView({
  base,
  mine,
  store,
  fields,
  sections,
  version,
  drafted,
  busy,
  onPublish,
  onEdit,
  onBack,
}: {
  base: string;
  mine: string;
  /** The page's draft as it is now: the version somebody else published, or what is being written over it. */
  store: MarkdownStore;
  /** The title and the properties that differ. */
  fields: { name: DraftField; mine: string; theirs: string }[];
  /** The pages a page can be under, to name them. */
  sections: { id: string; title: string }[];
  /** The version somebody else published. */
  version: number;
  /** True when there is a draft over that version. */
  drafted: boolean;
  busy: boolean;
  onPublish: (markdown: string, fields: FieldChoices) => void;
  /** `over` is the text the choice was made against. */
  onEdit: (markdown: string, fields: FieldChoices, over: string) => void;
  /** Absent when one of the two has to be chosen. */
  onBack?: () => void;
}) {
  const t = useTranslations('editor');
  const id = useId();
  const now = useSyncExternalStore(store.subscribe, store.getSnapshot, () => '');
  const [theirs, setTheirs] = useState(now);
  const parts = useMemo(() => compareTexts(base, mine, theirs), [base, mine, theirs]);
  const [choices, setChoices] = useState<ReadonlyMap<number, Side>>(new Map());
  const [fieldChoices, setFieldChoices] = useState<Partial<Record<DraftField, Side>>>({});
  const places = parts.flatMap((part, index) => ('same' in part ? [] : [{ part, index }]));

  const theirLabel = drafted ? t('compareDraft') : t('compareTheirs', { version });
  const say = (name: DraftField, value: string): string => {
    if (name === 'parentId') return sections.find((section) => section.id === value)?.title ?? t('compareTop');
    if (name === 'kind') return t(value === 'human' ? 'kindHuman' : 'kindTechnical');
    return value.trim() === '' ? t('compareNothing') : value;
  };
  const answer = (go: (markdown: string, chosen: FieldChoices, over: string) => void) => {
    const chosen = Object.fromEntries(fields.filter(({ name }) => fieldChoices[name] !== 'theirs').map((field) => [field.name, field.mine]));
    go(chosenText(parts, choices), chosen, theirs);
  };

  return (
    <div className="editor-compare">
      <p className="mt-5 max-w-[44rem] text-lg">{t('compareIntro', { count: places.length + fields.length, version })}</p>
      {fields.map(({ name, ...sides }) => (
        <fieldset key={name} className="mt-9 border-t-2 border-foreground pt-3.5">
          <legend className="sr-only">{t(FIELD_LABELS[name])}</legend>
          <h2 aria-hidden className="text-2xl font-bold tracking-tight">
            {t(FIELD_LABELS[name])}
          </h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            {(['mine', 'theirs'] as const).map((side) => (
              <Choice
                key={side}
                group={`${id}-${name}`}
                chosen={(fieldChoices[name] ?? 'mine') === side}
                label={side === 'mine' ? t('compareMine') : theirLabel}
                onChoose={() => setFieldChoices({ ...fieldChoices, [name]: side })}
              >
                {say(name, sides[side])}
              </Choice>
            ))}
          </div>
        </fieldset>
      ))}
      {places.map(({ part, index }, number) => {
        const marked = diffWords(part.theirs.trim(), part.mine.trim());
        const chosen = choices.get(index) ?? part.prefer;
        return (
          <fieldset key={index} className="mt-9 border-t-2 border-foreground pt-3.5">
            <legend className="sr-only">{part.heading ?? t('comparePlace', { number: number + 1 })}</legend>
            <h2 aria-hidden className="text-2xl font-bold tracking-tight">
              {part.heading ?? t('comparePlace', { number: number + 1 })}
            </h2>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              {(['mine', 'theirs'] as const).map((side) => {
                const segments = side === 'mine' ? marked?.added : marked?.removed;
                return (
                  <Choice
                    key={side}
                    group={`${id}-${index}`}
                    chosen={chosen === side}
                    label={side === 'mine' ? t('compareMine') : theirLabel}
                    onChoose={() => setChoices(new Map(choices).set(index, side))}
                  >
                    {part[side].trim() === ''
                      ? t('compareNothing')
                      : segments
                        ? segments.map((segment, at) => (segment.changed ? <mark key={at} className="bg-secondary font-semibold text-foreground">{segment.text}</mark> : segment.text))
                        : part[side].trim()}
                  </Choice>
                );
              })}
            </div>
          </fieldset>
        );
      })}
      {now === theirs || busy ? null : (
        <div role="status" className="mt-9 grid justify-items-start gap-3 border-2 border-foreground p-4">
          <p>{t('compareMoved')}</p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setTheirs(now);
              setChoices(new Map());
            }}
          >
            {t('compareAgain')}
          </Button>
        </div>
      )}
      <div className="mt-9 flex flex-wrap gap-2 border-t-2 border-foreground pt-4">
        <Button disabled={busy || now !== theirs} onClick={() => answer(onPublish)}>
          {t('comparePublish')}
        </Button>
        <Button variant="outline" disabled={busy || now !== theirs} onClick={() => answer(onEdit)}>
          {t('compareEdit')}
        </Button>
        {onBack ? (
          <Button variant="ghost" onClick={onBack}>
            {t('compareBack')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function Choice({ group, chosen, label, onChoose, children }: { group: string; chosen: boolean; label: string; onChoose: () => void; children: ReactNode }) {
  return (
    <label className={cn('grid cursor-pointer content-start gap-2 border p-4', chosen ? 'border-foreground outline outline-foreground' : 'border-border')}>
      <span className="flex items-center gap-2 text-sm font-semibold">
        <input type="radio" name={group} checked={chosen} onChange={onChoose} />
        {label}
      </span>
      <span className="[overflow-wrap:anywhere] whitespace-pre-wrap">{children}</span>
    </label>
  );
}
