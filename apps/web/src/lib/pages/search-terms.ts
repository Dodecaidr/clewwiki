/** What to try for the words of a search that no page has as they are. */

export function searchTerms(text: string, limit = 8): string[] {
  const words = text
    .toLowerCase()
    .replaceAll('ё', 'е')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 0);
  return [...new Set(words)].slice(0, limit);
}

const LATIN = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`";
const CYRILLIC = 'йцукенгшщзхъфывапролджэячсмитьбюе';

/** The same keys on the other layout: `ljrevtyn` for `документ`. Null when that is no word. */
export function otherLayout(word: string): string | null {
  const [from, to] = /[а-я]/.test(word) ? [CYRILLIC, LATIN] : [LATIN, CYRILLIC];
  const typed = [...word].map((letter) => to[from.indexOf(letter)] ?? letter).join('');
  return typed !== word && /^[\p{L}\p{N}]+$/u.test(typed) ? typed : null;
}

/** True when `limit` changes or fewer turn one word into the other; two swapped letters are one change. */
export function within(a: string, b: string, limit: number): boolean {
  if (Math.abs(a.length - b.length) > limit) return false;
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      let cost = Math.min(last[j]! + 1, row[j - 1]! + 1, last[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cost = Math.min(cost, before[j - 2]! + 1);
      row.push(cost);
    }
    if (Math.min(...row) > limit) return false;
    before = last;
    last = row;
  }
  return last[b.length]! <= limit;
}

/** `командировочные` and `командировок`: long words that begin alike for most of their length. */
function sameRoot(a: string, b: string): boolean {
  let shared = 0;
  while (shared < a.length && a[shared] === b[shared]) shared += 1;
  return shared >= 6 && shared >= Math.max(a.length, b.length) * 0.6;
}

/** The word itself, then what it may have been meant to be, of the words in `known`. */
export function alternativesOf(term: string, known: Iterable<string>): string[] {
  const found = new Set([term]);
  const layout = otherLayout(term);
  if (layout) found.add(layout);
  // Short words are all alike: `api` is one letter from `app`.
  for (const word of term.length < 4 ? [] : known) {
    if (found.size >= 8) break;
    const limit = term.length < 8 ? 1 : 2;
    // The beginning of a longer word is compared too: `докуметн` with `документация`.
    if (sameRoot(term, word) || within(term, word, limit) || (word.length > term.length && within(term, word.slice(0, term.length), limit))) found.add(word);
  }
  return [...found];
}
