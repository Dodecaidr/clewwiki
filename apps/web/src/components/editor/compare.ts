import { diffSequence } from '@clewwiki/content/diff';

import { parseMarkdown } from './markdown-bridge';

/** A stretch of the page: the same on both sides, or a place to choose at. */
export type Part = { same: string } | { heading: string | null; mine: string; theirs: string; prefer: 'mine' | 'theirs' };

const MAX_BLOCKS = 5_000;

/** The top-level blocks of a page, each with the space above it; joined, they are the page. */
function blocksOf(markdown: string): string[] {
  const { segments, tail } = parseMarkdown(markdown);
  const blocks = segments.map((segment) => segment.gap + segment.source);
  return tail === '' ? blocks : [...blocks, tail];
}

const words = (blocks: string[]): string[] => blocks.map((block) => block.trim());

/** Blocks `start` to `end` of the page, written anew as blocks `from` to `to` of a text. */
interface Change {
  start: number;
  end: number;
  from: number;
  to: number;
}

function changesOf(base: string[], text: string[]): Change[] {
  const changes: Change[] = [];
  let open: Change | null = null;
  let [at, own] = [0, 0];
  for (const edit of diffSequence(base, text, 2_000, MAX_BLOCKS).edits) {
    if (edit.kind === 'equal') {
      open = null;
      at += 1;
      own += 1;
      continue;
    }
    if (!open) changes.push((open = { start: at, end: at, from: own, to: own }));
    if (edit.kind === 'delete') open.end = at += 1;
    else open.to = own += 1;
  }
  return changes;
}

/** Side by side is not in the same place: a paragraph put in after one that was rewritten is a change of its own. */
const meet = (a: Change, b: Change): boolean => (a.start < b.end && b.start < a.end) || (a.start === b.start && a.end === b.end);

/**
 * Two texts that grew from one page, block by block. Where only one of them has
 * changed the page, that one is preferred.
 */
export function compareTexts(base: string, mine: string, theirs: string): Part[] {
  const before = blocksOf(base);
  const texts = { mine: blocksOf(mine), theirs: blocksOf(theirs) };
  const page = words(before);
  const left = { mine: changesOf(page, words(texts.mine)), theirs: changesOf(page, words(texts.theirs)) };
  /** How far the blocks of a text are shifted against the page's, after the changes passed so far. */
  const shift = { mine: 0, theirs: 0 };
  const parts: Part[] = [];
  let at = 0;
  let heading: string | null = null;

  const pass = (until: number) => {
    for (; at < until; at += 1) {
      const block = texts.theirs[at + shift.theirs]!;
      heading = /^#{1,6}\s+(.+?)\s*#*$/m.exec(block.trim().split('\n')[0]!)?.[1] ?? heading;
      parts.push({ same: block });
    }
  };

  while (left.mine.length > 0 || left.theirs.length > 0) {
    const [first, second] = [left.mine[0], left.theirs[0]];
    const mineFirst = !second || (first !== undefined && (first.start < second.start || (first.start === second.start && first.end <= second.end)));
    const place = { ...(mineFirst ? first! : second) };
    const taken = { mine: [] as Change[], theirs: [] as Change[] };
    // Everything that touches this place, from either side, belongs to it.
    for (let grew = true; grew; ) {
      grew = false;
      for (const side of ['mine', 'theirs'] as const) {
        const next = left[side][0];
        if (!next || !(meet(place, next) || (taken.mine.length + taken.theirs.length === 0 && next === (mineFirst ? first : second)))) continue;
        taken[side].push(left[side].shift()!);
        place.start = Math.min(place.start, next.start);
        place.end = Math.max(place.end, next.end);
        grew = true;
      }
    }
    pass(place.start);
    const textOf = (side: 'mine' | 'theirs') => {
      const from = place.start + shift[side];
      for (const change of taken[side]) shift[side] += change.to - change.from - (change.end - change.start);
      return texts[side].slice(from, place.end + shift[side]).join('');
    };
    const [own, other] = [textOf('mine'), textOf('theirs')];
    if (own.trim() === other.trim()) parts.push({ same: other });
    else parts.push({ heading, mine: own, theirs: other, prefer: taken.mine.length === 0 ? 'theirs' : 'mine' });
    at = place.end;
  }
  pass(before.length);
  return parts;
}

export function chosenText(parts: Part[], choices: ReadonlyMap<number, 'mine' | 'theirs'>): string {
  let text = '';
  parts.forEach((part, index) => {
    const next = 'same' in part ? part.same : part[choices.get(index) ?? part.prefer];
    // A block that opened its own page has no space above it; here it may not be the first.
    text += text !== '' && next !== '' && !/\n\s*$/.test(text) && !/^\s*\n/.test(next) ? `\n\n${next}` : next;
  });
  return text;
}
