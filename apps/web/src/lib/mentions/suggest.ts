import { NOT_IN_A_WORD, mentionKey } from './parse';

/** Somebody who can be offered while a name is being typed. */
export interface Mentionable {
  type: 'user' | 'agent';
  id: string;
  name: string;
  /** Their name as a mention has to be written. */
  mention: string;
}

const MAX_OFFERED = 8;

/**
 * Who fits what was typed after `@`: names that begin with it, then names with
 * a word that does, then any that contain it.
 */
export function matchMentionable(all: readonly Mentionable[], typed: string): Mentionable[] {
  const query = mentionKey(typed);
  const rank = (entry: Mentionable): number => {
    const name = mentionKey(entry.name);
    if (name.startsWith(query)) return 0;
    if (name.split(/[\s._-]+/).some((word) => word.startsWith(query))) return 1;
    return name.includes(query) ? 2 : 3;
  };
  return all
    .map((entry) => ({ entry, rank: rank(entry) }))
    .filter((candidate) => candidate.rank < 3)
    .sort((a, b) => a.rank - b.rank || a.entry.name.localeCompare(b.entry.name))
    .slice(0, MAX_OFFERED)
    .map((candidate) => candidate.entry);
}

const UNFINISHED = new RegExp(`${NOT_IN_A_WORD}@\\[?([\\p{L}\\p{N}][^\\n@[\\]]{0,59})?$`, 'u');

/** The unfinished mention that ends at `caret`, if there is one: where its `@` is and what follows it. */
export function mentionBeingTyped(text: string, caret: number): { from: number; query: string } | null {
  const match = UNFINISHED.exec(text.slice(0, caret));
  return match ? { from: match.index, query: match[1] ?? '' } : null;
}
