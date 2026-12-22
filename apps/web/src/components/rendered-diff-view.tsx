'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { PageBody } from '@/components/page-body';
import type { RenderedBlock } from '@/lib/pages/rendered-diff';
import { cn } from '@/lib/utils';

/** Unchanged blocks kept on each side of a change, to show where it is. */
const CONTEXT = 1;

type Section = { type: 'block'; block: RenderedBlock; first: boolean } | { type: 'same'; html: string[] } | { type: 'fold'; html: string[] };

function sections(blocks: RenderedBlock[]): Section[] {
  const out: Section[] = [];
  let index = 0;
  while (index < blocks.length) {
    const block = blocks[index]!;
    if (block.kind !== 'same') {
      out.push({ type: 'block', block, first: index === 0 || blocks[index - 1]!.kind === 'same' });
      index += 1;
      continue;
    }
    const from = index;
    while (index < blocks.length && blocks[index]!.kind === 'same') index += 1;
    const run = blocks.slice(from, index).map((entry) => entry.html);
    const head = from === 0 ? 0 : CONTEXT;
    const tail = index === blocks.length ? 0 : CONTEXT;
    // Folding a single block would save nothing.
    if (run.length <= head + tail + 1) {
      out.push({ type: 'same', html: run });
      continue;
    }
    if (head > 0) out.push({ type: 'same', html: run.slice(0, head) });
    out.push({ type: 'fold', html: run.slice(head, run.length - tail) });
    if (tail > 0) out.push({ type: 'same', html: run.slice(run.length - tail) });
  }
  return out;
}

/** Drawn only when opened: a diagram laid out while hidden comes out empty. */
function Fold({ html }: { html: string[] }) {
  const t = useTranslations('reviews');
  const [open, setOpen] = useState(false);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 rounded-(--radius-base) bg-muted px-3 py-1.5 text-left text-xs text-muted-foreground hover:text-foreground"
      >
        <span aria-hidden>{open ? '▾' : '▸'}</span>
        {t('blocksSame', { count: html.length })}
      </button>
      {open ? <PageBody html={html.join('\n')} /> : null}
    </div>
  );
}

/** Two versions as one page, with what changed marked where it is. */
export function RenderedDiffView({ blocks }: { blocks: RenderedBlock[] }) {
  const t = useTranslations('reviews');
  const label = { changed: t('blockChanged'), added: t('blockAdded'), removed: t('blockRemoved'), same: '' };
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 rounded-(--radius-base) border border-border bg-card p-4 sm:p-6">
      {sections(blocks).map((section, index) =>
        section.type === 'fold' ? (
          <Fold key={index} html={section.html} />
        ) : section.type === 'same' ? (
          <PageBody key={index} html={section.html.join('\n')} />
        ) : (
          <div
            key={index}
            data-change={section.first ? '' : undefined}
            className={cn('min-w-0 scroll-mt-24', section.block.kind === 'changed' && 'border-l-3 border-warning pl-3')}
          >
            <span className="sr-only">{label[section.block.kind]}: </span>
            <PageBody html={section.block.html} />
          </div>
        ),
      )}
    </div>
  );
}
