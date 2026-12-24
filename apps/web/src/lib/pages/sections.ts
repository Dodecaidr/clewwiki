import { and, desc, eq, lte } from 'drizzle-orm';
import { pageRevisions } from '@clewwiki/db';

import { getDatabase } from '../db';
import { fenceOf, linesOf } from './fences';

/**
 * Who last changed each section of a page.
 *
 * Nothing stores that: a version is a whole body. So the sections of the
 * current body are looked for in older versions, newest first, until each has
 * been found missing from one — the version after that is where it was written.
 */

export interface PageSection {
  /** The line of the body its heading is on, counted from 1. */
  line: number;
  heading: string;
  /** Which of the sections with this heading it is: two may share one. */
  nth: number;
  text: string;
}

export interface SectionAuthor {
  type: 'user' | 'agent';
  id: string;
  at: Date;
}

// It only looks at how a line begins, as in ./fences.
const HEADING = /^ {0,3}(#{1,6})(?=[ \t]|$)/;

const isBlank = (char: string | undefined) => char === ' ' || char === '\t';

/** The words of a heading: what follows the marks, without the marks that may close it. */
function headingText(rest: string): string {
  const text = rest.trim();
  let end = text.length;
  while (text[end - 1] === '#') end -= 1;
  return end === 0 || (end < text.length && isBlank(text[end - 1])) ? text.slice(0, end).trimEnd() : text;
}

interface Heading {
  line: number;
  depth: number;
  text: string;
}

/** The `#` headings of a body, leaving out what only looks like one inside a code block. */
export function headingsOf(lines: readonly string[]): Heading[] {
  return scan(lines).headings;
}

/** True when a code block is still open at the end. */
export function openFence(lines: readonly string[]): boolean {
  return scan(lines).open;
}

function scan(lines: readonly string[]): { headings: Heading[]; open: boolean } {
  const headings: Heading[] = [];
  let fence: string | null = null;
  lines.forEach((line, index) => {
    const marks = fenceOf(line);
    if (fence !== null) {
      if (marks?.marks.startsWith(fence) && marks.rest.trim() === '') fence = null;
      return;
    }
    if (marks) {
      fence = marks.marks;
      return;
    }
    const heading = HEADING.exec(line);
    if (heading?.[1]) headings.push({ line: index + 1, depth: heading[1].length, text: headingText(line.slice(heading[0].length)) });
  });
  return { headings, open: fence !== null };
}

export { linesOf };

/**
 * The depth at which a page falls into sections: the highest that is used more
 * than once. A page with one title over its sections is cut at the sections.
 */
export function sectionDepth(body: string): number {
  const depths = headingsOf(linesOf(body)).map((heading) => heading.depth);
  if (depths.length === 0) return 2;
  const repeated = [1, 2, 3, 4, 5, 6].find((depth) => depths.filter((entry) => entry === depth).length > 1);
  return repeated ?? Math.min(...depths);
}

export function splitSections(body: string, depth: number): PageSection[] {
  const lines = linesOf(body);
  const starts = headingsOf(lines).filter((heading) => heading.depth <= depth);
  const seen = new Map<string, number>();
  return starts.map((heading, index) => {
    const nth = seen.get(heading.text) ?? 0;
    seen.set(heading.text, nth + 1);
    const end = (starts[index + 1]?.line ?? lines.length + 1) - 1;
    return { line: heading.line, heading: heading.text, nth, text: lines.slice(heading.line - 1, end).join('\n').trimEnd() };
  });
}

const keyOf = (section: PageSection) => `${section.nth}\n${section.text}`;

export interface SectionVersion extends SectionAuthor {
  body: string;
}

/**
 * Matches sections against versions given newest first, the first of them being
 * the body itself. Returns what is settled and whether older ones are needed.
 */
export class SectionTracker {
  readonly authors = new Map<number, SectionAuthor>();
  private open: PageSection[];
  private newer: SectionAuthor | null = null;

  constructor(
    body: string,
    private readonly depth: number,
  ) {
    this.open = splitSections(body, depth);
  }

  get settled(): boolean {
    return this.open.length === 0;
  }

  read(version: SectionVersion): void {
    if (this.settled) return;
    const there = new Set(splitSections(version.body, this.depth).map(keyOf));
    const after = this.newer;
    if (after) {
      this.open = this.open.filter((section) => {
        if (there.has(keyOf(section))) return true;
        this.authors.set(section.line, after);
        return false;
      });
    }
    this.newer = { type: version.type, id: version.id, at: version.at };
  }

  /** There is no older version: what is left has been there from the start. */
  finish(): void {
    if (this.newer) for (const section of this.open) this.authors.set(section.line, this.newer);
    this.open = [];
  }
}

/** Longer bodies are not compared: the page is read, not studied. */
const MAX_BODY = 200_000;
const BATCH = 8;
/** Past this many versions a section is left without a name rather than kept looking for. */
const MAX_VERSIONS = 64;

/** A version never changes, so neither does the answer for it. */
const remembered = new Map<string, Map<number, SectionAuthor>>();
const MAX_REMEMBERED = 200;

/** Authors by the line of each section's heading in the body of `version`. */
export async function getSectionAuthors(
  workspaceId: string,
  page: { id: string; version: number; body: string },
  depth: number,
): Promise<ReadonlyMap<number, SectionAuthor>> {
  if (page.body.length > MAX_BODY) return new Map();
  const key = `${workspaceId}:${page.id}:${page.version}`;
  const known = remembered.get(key);
  if (known) return known;

  const tracker = new SectionTracker(page.body, depth);
  for (let read = 0; !tracker.settled && read < MAX_VERSIONS; read += BATCH) {
    const rows = await getDatabase()
      .select({
        body: pageRevisions.body,
        type: pageRevisions.authorType,
        id: pageRevisions.authorId,
        at: pageRevisions.createdAt,
      })
      .from(pageRevisions)
      .where(and(eq(pageRevisions.pageId, page.id), lte(pageRevisions.version, page.version)))
      .orderBy(desc(pageRevisions.version))
      .offset(read)
      .limit(BATCH);
    for (const row of rows) tracker.read(row);
    if (rows.length < BATCH) tracker.finish();
  }
  if (remembered.size >= MAX_REMEMBERED) remembered.delete(remembered.keys().next().value ?? '');
  remembered.set(key, tracker.authors);
  return tracker.authors;
}
