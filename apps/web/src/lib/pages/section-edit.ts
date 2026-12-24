import { computeContentHash } from './content';
import { PageServiceError } from './errors';
import { openFence, headingsOf, linesOf } from './sections';

/**
 * One section of a page, read and written by itself.
 *
 * A section is a heading and everything under it up to the next heading of the
 * same level or above, so a chapter carries its subsections. It is named by the
 * words of its heading, the way the page view names it in a link. Its own hash
 * is what a write is built on: another section may have changed in the meantime,
 * and that is no reason to refuse.
 */

/** The most a page holds, the same as when it is written whole. */
export const MAX_BODY_LENGTH = 1_000_000;

export interface LocatedSection {
  id: string;
  heading: string;
  level: number;
  /** Lines of the body, the first counted from 0 and the last not included. */
  from: number;
  to: number;
  text: string;
  hash: string;
}

/** The words of a heading as an address, shared with the links the page view makes. */
export function headingWords(text: string): string {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join('-').slice(0, 80) ?? 'section';
}

/**
 * Gives every heading a name of its own: the second "Setup" is `setup-2`. It
 * remembers where it stopped, because a page may hold thousands of one name.
 */
export function uniqueNames(): (words: string) => string {
  const taken = new Set<string>();
  const last = new Map<string, number>();
  return (words) => {
    let count = last.get(words) ?? 1;
    let name = count === 1 ? words : `${words}-${count}`;
    while (taken.has(name)) {
      count += 1;
      name = `${words}-${count}`;
    }
    last.set(words, count);
    taken.add(name);
    return name;
  };
}

/** A name is cut at 80 characters, so there is no need to read all of a very long heading. */
const MAX_NAMED = 1_000;

/** A heading's words without the Markdown around them: a link's address is not part of its name. */
const plain = (heading: string): string => heading.slice(0, MAX_NAMED).replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1');

/** Lines with whatever ends them, so that putting them back together changes nothing. */
const rawLines = (body: string): string[] => body.split(/(?<=\r\n|\n|\r(?!\n))/);

export function locateSections(body: string): LocatedSection[] {
  const raw = rawLines(body);
  const headings = headingsOf(linesOf(body)).filter((heading) => heading.text !== '');
  // Where each section ends, read from the last heading up: the next one of its level or above.
  const nearest: number[] = Array.from({ length: 7 }, () => raw.length);
  const ends = headings.map(() => raw.length);
  for (let index = headings.length - 1; index >= 0; index -= 1) {
    const { depth, line } = headings[index]!;
    ends[index] = Math.min(...nearest.slice(1, depth + 1));
    nearest[depth] = line - 1;
  }
  const name = uniqueNames();
  return headings.map((heading, index) => {
    const id = name(headingWords(plain(heading.text)));
    const from = heading.line - 1;
    const to = ends[index]!;
    const text = raw.slice(from, to).join('').trimEnd();
    return { id, heading: heading.text, level: heading.depth, from, to, text, hash: computeContentHash(text) };
  });
}

export function findSection(body: string, id: string): LocatedSection {
  const sections = locateSections(body);
  const found = sections.find((section) => section.id === id);
  if (!found) {
    throw new PageServiceError('not_found', 'The page has no such section', {
      sections: sections.slice(0, 100).map((section) => section.id),
    });
  }
  return found;
}

/**
 * The body with one section replaced. An empty text takes the section out. The
 * new text has to be a section of the same level, or several: anything else
 * would change what the headings after it belong to.
 *
 * `from` is the line the section starts on, before and after: its name may have
 * changed with its heading, and another section may have the same one.
 */
export function replaceSection(body: string, id: string, baseHash: string, text: string): { body: string; from: number } {
  const section = findSection(body, id);
  if (section.hash !== baseHash) {
    throw new PageServiceError('stale_base', 'The section has changed since it was read', {
      section: id,
      current_section_hash: section.hash,
      your_base_hash: baseHash,
    });
  }
  const written = text.trim();
  if (written !== '') {
    const lines = linesOf(written);
    const headings = headingsOf(lines);
    if (headings[0]?.line !== 1 || headings[0].depth !== section.level || headings[0].text === '') {
      throw new PageServiceError(
        'validation',
        `The text of a section starts with its heading: a line with ${'#'.repeat(section.level)} and the title`,
        { reason: 'section_heading', level: section.level },
      );
    }
    if (headings.some((heading) => heading.depth < section.level)) {
      throw new PageServiceError('validation', 'The text of a section cannot hold a heading of a higher level', {
        reason: 'section_level',
        level: section.level,
      });
    }
    if (openFence(lines)) {
      throw new PageServiceError('validation', 'A code block in the text is not closed: it would swallow the rest of the page', {
        reason: 'open_code_block',
      });
    }
  }

  const raw = rawLines(body);
  const end = /\r\n/.test(body) ? '\r\n' : '\n';
  const before = raw.slice(0, section.from).join('');
  const after = raw.slice(section.to).join('');
  if (written === '') return { body: before + after, from: section.from };
  // What stood between this section and the next stays as it was.
  const old = raw.slice(section.from, section.to).join('');
  const gap = old.slice(old.trimEnd().length);
  const next = before + written + (gap === '' && after !== '' ? end + end : gap) + after;
  if (next.length > MAX_BODY_LENGTH) {
    throw new PageServiceError('validation', `The page would be longer than ${MAX_BODY_LENGTH} characters`, {
      reason: 'page_too_long',
    });
  }
  return { body: next, from: section.from };
}
