/**
 * Finding the names a text addresses.
 *
 * Two spellings. `@[Ada Lovelace]` takes any name, spaces included, and is what
 * a person's name needs. `@backend-agent` or `@Илья` — letters of any alphabet,
 * digits, `.`, `_`, `-` — is what a one-word name takes, and what people type
 * without being told.
 *
 * Code is skipped: `@Override` in a fence is Java, not a colleague. An e-mail
 * address is not a mention either, which is what the look-behind is for.
 *
 * Japanese and Chinese put no space around a name: `担当@Danaさん` addresses Dana.
 * So an `@` may follow such a character, and a bare name in another alphabet ends
 * where such characters begin. A name written in them is bracketed.
 *
 * This is parsing and nothing else — no database, so it can be tested as text.
 * Whether a name belongs to anybody is `./service`'s question.
 */

import { UNSPACED, isUnspaced } from '@clewwiki/content/scripts';

import { withoutCode } from '../pages/fences';

/** Most distinct names one text may address. A wall of mentions is a broadcast, and there is none. */
export const MAX_MENTIONS_PER_TEXT = 10;
const MAX_NAME_LENGTH = 100;

/** One pattern for both spellings: the first group is a bracketed name, the second a bare one. */
const SPACED = `(?!${UNSPACED})[\\p{L}\\p{N}]`;
const bare = (letter: string): string => `${letter}(?:(?:${letter}|[._-]){0,62}${letter})?`;
/** What an `@` may not follow: the letters of an address, or another `@`. */
export const NOT_IN_A_WORD = `(?<!${SPACED}|[_@])`;
const MENTION = new RegExp(
  `${NOT_IN_A_WORD}@(?:\\[([^\\]\\n]{1,100})\\](?!\\()|(${bare(SPACED)}|${bare(UNSPACED)}))`,
  'gu',
);
/** The editor writes `@\[Ada\]` and `docs\_bot`: in Markdown those are the same characters. */
const MARKDOWN_ESCAPE = /\\([[\]_.*~-])/g;

export interface MentionPart {
  text: string;
  /** The name this part addresses, or null for the words around it. */
  name: string | null;
}

/** A text cut into the names it addresses and everything between them, nothing lost. */
export function splitMentions(text: string): MentionPart[] {
  const parts: MentionPart[] = [];
  let last = 0;
  for (const match of text.matchAll(MENTION)) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index), name: null });
    parts.push({ text: match[0], name: (match[1] ?? match[2] ?? '').trim() });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), name: null });
  return parts;
}

/** The text as a reader should see it where a link has no place: `@Ada Lovelace`, without the brackets. */
export const plainMentions = (text: string): string =>
  splitMentions(text)
    .map((part) => (part.name === null ? part.text : `@${part.name}`))
    .join('');

/** The names a text mentions, as written, once each, in the order they appear. */
export function parseMentions(text: string): string[] {
  const prose = withoutCode(text).replace(MARKDOWN_ESCAPE, '$1');
  const seen = new Set<string>();
  const names: string[] = [];
  for (const { name } of splitMentions(prose)) {
    if (name === null) continue;
    const key = mentionKey(name);
    if (name === '' || name.length > MAX_NAME_LENGTH || seen.has(key)) continue;
    seen.add(key);
    names.push(name);
    if (names.length === MAX_MENTIONS_PER_TEXT) break;
  }
  return names;
}

/** What two spellings of one name have in common: case and surrounding space do not matter. */
export function mentionKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** How to write a mention of this name: bare when it can be, bracketed when it has to be. */
export function mentionSyntax(name: string): string {
  return !isUnspaced(name) && /^[\p{L}\p{N}](?:[\p{L}\p{N}._-]{0,62}[\p{L}\p{N}])?$/u.test(name) ? `@${name}` : `@[${name}]`;
}
