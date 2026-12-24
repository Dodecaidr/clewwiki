// Only how a line begins is looked at. A line may be a megabyte long, and an
// expression that also describes its end tries every way to get there.
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

export const linesOf = (body: string) => body.split(/\r\n|\n|\r/);

/** The marks that open or close a code block on this line, and what follows them. */
export function fenceOf(line: string): { marks: string; rest: string } | null {
  const found = FENCE.exec(line);
  if (!found?.[1]) return null;
  const rest = line.slice(found[0].length);
  // After backticks no other backtick: a line like ```npm test``` is code in a sentence.
  return found[1].startsWith('`') && rest.includes('`') ? null : { marks: found[1], rest };
}

/** A text without its code, fenced and inline: what is left are the words, where a name or an issue key means something. */
export function withoutCode(text: string): string {
  let fence: string | null = null;
  const kept = linesOf(text).filter((line) => {
    // Inside a list a code block stands as far in as the list does.
    const marks = fenceOf(line.trimStart());
    if (fence !== null) {
      if (marks?.marks.startsWith(fence) && marks.rest.trim() === '') fence = null;
      return false;
    }
    if (marks) fence = marks.marks;
    return marks === null;
  });
  return kept.join('\n').replace(/`[^`\n]*`/g, ' ');
}
