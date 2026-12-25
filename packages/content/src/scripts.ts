/**
 * Writing without spaces.
 *
 * Japanese and Chinese run their words together, so a "word" cannot be found by
 * looking for the letters between two spaces: that finds a whole phrase.
 */

/** One Chinese character or Japanese letter, as part of a regular expression with the `u` flag. */
export const UNSPACED = '[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}ー]';

const ANY_UNSPACED = new RegExp(UNSPACED, 'u');
const HAS_KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const ONLY_HIRAGANA = /^[\p{Script=Hiragana}ー]+$/u;

export const isUnspaced = (text: string): boolean => ANY_UNSPACED.test(text);

/**
 * The words of such a text that say what it is about: without the particles
 * between them, and without single characters when there are longer words.
 */
export function unspacedWords(text: string): string[] {
  const segmenter = new Intl.Segmenter(HAS_KANA.test(text) ? 'ja' : 'zh', { granularity: 'word' });
  const words = [...segmenter.segment(text)]
    .filter(({ isWordLike, segment }) => isWordLike && !ONLY_HIRAGANA.test(segment))
    .map(({ segment }) => segment);
  const long = words.filter((word) => word.length > 1);
  return [...new Set(long.length > 0 ? long : words)];
}
