import { TOKEN_PATTERN, alignSimilar, diffSequence } from '@clewwiki/content/diff';
import { UNSPACED } from '@clewwiki/content/scripts';
import type { Element, ElementContent, Root } from 'hast';

import { boundedText } from '@/lib/bounded';
import { markdownTree, treeToHtml } from '@/lib/pages/markdown';
import type { RenderLabels } from '@/lib/pages/markdown';

/**
 * Two versions of a page compared as a reader sees them: headings, lists and
 * tables, with the words that changed marked inside them.
 *
 * Both versions go through the renderer the page view uses, sanitiser and all,
 * and are compared as trees after it. What is added here — `<ins>`, `<del>` and
 * the classes below — is therefore never something a page body could have
 * written, and page text stays text nodes all the way to the serialiser.
 */
export type RenderedBlockKind = 'same' | 'changed' | 'added' | 'removed';

export interface RenderedBlock {
  kind: RenderedBlockKind;
  html: string;
}

export interface RenderedDiff {
  blocks: RenderedBlock[];
  /** How many blocks differ. */
  changes: number;
  /**
   * True when the texts differ and the pages look the same: only the way the
   * Markdown is written has changed.
   */
  sourceOnly: boolean;
}

/** Past this many blocks on one side the comparison is left to the source view. */
export const MAX_RENDERED_BLOCKS = 1_500;
const MAX_BLOCK_EDITS = 600;
/** Two blocks with less than this in common are a removal and an addition. */
const SIMILAR = 0.4;
/** Inside a list or a table a short row changes a lot when one word does. */
const SIMILAR_ROW = 0.25;
const MAX_TOKENS = 6_000;

const CONTAINERS = new Set(['ul', 'ol', 'table', 'thead', 'tbody', 'tr', 'blockquote', 'div', 'section', 'dl']);
/** Elements that are one thing: compared whole, never opened. */
const ATOMS = new Set(['img', 'br', 'input', 'svg', 'hr']);

const isElement = (node: { type: string }): node is Element => node.type === 'element';
const html = (node: Element | ElementContent): string => treeToHtml([node]);

function textOf(node: ElementContent | Root['children'][number]): string {
  if (node.type === 'text') return node.value;
  return 'children' in node ? node.children.map((child) => textOf(child)).join(' ') : '';
}

const WORD = new RegExp(`${UNSPACED}|(?:(?!${UNSPACED})[\\p{L}\\p{N}])+`, 'gu');
const wordsOf = (value: string): string[] => value.toLowerCase().match(WORD) ?? [];

/** Shared words over all words, counting repeats; 1 for the same words. */
function similarity(a: Element, b: Element): number {
  if (a.tagName !== b.tagName) return 0;
  const left = wordsOf(textOf(a));
  const right = wordsOf(textOf(b));
  if (left.length + right.length === 0) return ATOMS.has(a.tagName) ? 0 : 1;
  const counts = new Map<string, number>();
  for (const word of left) counts.set(word, (counts.get(word) ?? 0) + 1);
  let shared = 0;
  for (const word of right) {
    const count = counts.get(word) ?? 0;
    if (count > 0) {
      shared += 1;
      counts.set(word, count - 1);
    }
  }
  return (2 * shared) / (left.length + right.length);
}

function withClass(node: Element, name: string): Element {
  const own = node.properties?.className;
  const list = Array.isArray(own) ? own.map(String) : [];
  return { ...node, properties: { ...node.properties, className: [...list, name] } };
}

/**
 * The class tells a comparison's mark from a strikethrough somebody wrote: the
 * sanitiser lets `<del>` through and never lets this class.
 */
const wrap = (tagName: 'ins' | 'del', children: ElementContent[], block = false): Element => ({
  type: 'element',
  tagName,
  properties: { className: [`diff-${tagName}`, ...(block ? ['diff-block'] : [])] },
  children,
});

/** Marks a whole element. A row or an item keeps its place in its parent. */
function whole(node: Element, tag: 'ins' | 'del'): Element {
  const name = tag === 'ins' ? 'diff-added' : 'diff-removed';
  if (['li', 'tr', 'td', 'th', 'thead', 'tbody'].includes(node.tagName)) {
    if (node.tagName === 'tr' || node.tagName === 'thead' || node.tagName === 'tbody') {
      return withClass(
        { ...node, children: node.children.map((child) => (isElement(child) ? whole(child, tag) : child)) },
        name,
      );
    }
    return withClass({ ...node, children: [wrap(tag, node.children)] }, name);
  }
  return wrap(tag, [node], true);
}

interface Token {
  /** What two tokens are compared by. */
  key: string;
  node: ElementContent;
  /** The inline elements around it, outermost first. */
  around: Element[];
}

/** A paragraph as words, each knowing whether it is bold, a link and so on. */
function tokensOf(nodes: ElementContent[], around: Element[] = [], out: Token[] = []): Token[] {
  const context = around.map((node) => `${node.tagName}${JSON.stringify(node.properties)}`).join('>');
  for (const node of nodes) {
    if (node.type === 'text') {
      for (const word of node.value.match(TOKEN_PATTERN) ?? []) {
        // Any run of white space reads the same on a page.
        out.push({ key: `${context}|${word.trim() === '' ? ' ' : word}`, node: { type: 'text', value: word }, around });
      }
    } else if (isElement(node)) {
      if (ATOMS.has(node.tagName) || node.children.length === 0) out.push({ key: `${context}|${html(node)}`, node, around });
      else tokensOf(node.children, [...around, node], out);
    }
  }
  return out;
}

/** Puts words back together under the elements they came from. */
function rebuild(tokens: Token[], depth = 0): ElementContent[] {
  const out: ElementContent[] = [];
  let index = 0;
  while (index < tokens.length) {
    const owner = tokens[index]!.around[depth];
    if (!owner) {
      const node = tokens[index]!.node;
      const last = out.at(-1);
      if (node.type === 'text' && last?.type === 'text') last.value += node.value;
      else out.push(node.type === 'text' ? { ...node } : node);
      index += 1;
      continue;
    }
    const from = index;
    while (index < tokens.length && tokens[index]!.around[depth] === owner) index += 1;
    out.push({ ...owner, children: rebuild(tokens.slice(from, index), depth + 1) });
  }
  return out;
}

function mergeInline(before: Element, after: Element): Element | null {
  const old = tokensOf(before.children);
  const now = tokensOf(after.children);
  if (old.length + now.length > MAX_TOKENS) return null;
  const { edits, coarse } = diffSequence(old.map((token) => token.key), now.map((token) => token.key), 800, MAX_TOKENS);
  if (coarse) return null;

  const children: ElementContent[] = [];
  let index = 0;
  while (index < edits.length) {
    const kind = edits[index]!.kind;
    const run: Token[] = [];
    while (index < edits.length && edits[index]!.kind === kind) {
      const edit = edits[index]!;
      run.push(kind === 'delete' ? old[edit.oldIndex]! : now[edit.newIndex]!);
      index += 1;
    }
    const nodes = rebuild(run);
    if (kind === 'equal') children.push(...nodes);
    else children.push(wrap(kind === 'delete' ? 'del' : 'ins', nodes));
  }
  return { ...after, children };
}

/** Code is read line by line, and its spaces mean something. */
function mergeCode(before: Element, after: Element): Element | null {
  const inner = after.children.find(isElement);
  const lines = (node: Element) => rawText(node).replace(/\n$/, '').split('\n');
  const { edits, coarse } = diffSequence(lines(before), lines(after), 1_000, 10_000);
  if (coarse) return null;
  const old = lines(before);
  const now = lines(after);
  const children = edits.map((edit): ElementContent => {
    if (edit.kind === 'equal') return { type: 'text', value: `${now[edit.newIndex]!}\n` };
    const removed = edit.kind === 'delete';
    const text = `${removed ? '− ' : '+ '}${removed ? old[edit.oldIndex]! : now[edit.newIndex]!}\n`;
    return wrap(removed ? 'del' : 'ins', [{ type: 'text', value: text }]);
  });
  const code: Element = { type: 'element', tagName: 'code', properties: inner?.properties ?? {}, children };
  return { ...after, children: [code] };
}

function rawText(node: ElementContent): string {
  if (node.type === 'text') return node.value;
  return 'children' in node ? node.children.map((child) => rawText(child)).join('') : '';
}

const classesOf = (node: Element): string[] =>
  Array.isArray(node.properties?.className) ? node.properties.className.map(String) : [];

/** A diagram or a chart: its picture is compared by eye, before and after. */
const isPicture = (node: Element) =>
  classesOf(node).some((name) => name === 'mermaid' || name === 'chart-block' || name === 'chart-error');

/** One element that shows both versions, or null when they are better shown apart. */
function merge(before: Element, after: Element): Element | null {
  if (before.tagName !== after.tagName || isPicture(before) || isPicture(after)) return null;
  if (after.tagName === 'pre') return mergeCode(before, after);
  if (after.tagName === 'tr') {
    const old = before.children.filter(isElement);
    const now = after.children.filter(isElement);
    // The same columns: each cell with the one it replaced, however different.
    if (old.length === now.length && old.every((cell, index) => cell.tagName === now[index]!.tagName)) {
      return { ...after, children: now.map((cell, index) => merge(old[index]!, cell) ?? cell) };
    }
  }
  const holdsBlocks = (node: Element) =>
    CONTAINERS.has(node.tagName) ||
    node.children.some((child) => isElement(child) && (CONTAINERS.has(child.tagName) || child.tagName === 'p' || child.tagName === 'pre'));
  if (holdsBlocks(before) || holdsBlocks(after)) {
    return { ...after, children: mergeChildren(before.children, after.children) };
  }
  return mergeInline(before, after);
}

/** Loose text beside blocks, as in a list item with a list in it, as an element of its own. */
function units(nodes: ElementContent[]): Element[] {
  const out: Element[] = [];
  let loose: ElementContent[] = [];
  const flush = () => {
    if (loose.some((node) => node.type !== 'text' || node.value.trim() !== '')) {
      out.push({ type: 'element', tagName: 'span', properties: {}, children: loose });
    }
    loose = [];
  };
  for (const node of nodes) {
    if (isElement(node) && (CONTAINERS.has(node.tagName) || ['li', 'td', 'th', 'p', 'pre', 'hr', 'dt', 'dd'].includes(node.tagName) || /^h[1-6]$/.test(node.tagName))) {
      flush();
      out.push(node);
    } else {
      loose.push(node);
    }
  }
  flush();
  return out;
}

interface Pairing {
  kind: 'same' | 'pair' | 'removed' | 'added';
  before?: Element;
  after?: Element;
}

/** Lines two lists of elements up: the same, rewritten, gone, new. */
function pair(before: Element[], after: Element[], threshold: number): Pairing[] {
  const { edits } = diffSequence(before.map(html), after.map(html), MAX_BLOCK_EDITS, 2 * MAX_RENDERED_BLOCKS);
  const out: Pairing[] = [];
  let index = 0;
  while (index < edits.length) {
    if (edits[index]!.kind === 'equal') {
      out.push({ kind: 'same', after: after[edits[index]!.newIndex]! });
      index += 1;
      continue;
    }
    const gone: Element[] = [];
    const come: Element[] = [];
    while (index < edits.length && edits[index]!.kind !== 'equal') {
      const edit = edits[index]!;
      if (edit.kind === 'delete') gone.push(before[edit.oldIndex]!);
      else come.push(after[edit.newIndex]!);
      index += 1;
    }
    let left = 0;
    let right = 0;
    for (const [a, b] of [...alignSimilar(gone, come, similarity, threshold), [gone.length, come.length] as const]) {
      while (left < a) out.push({ kind: 'removed', before: gone[left++]! });
      while (right < b) out.push({ kind: 'added', after: come[right++]! });
      if (a < gone.length && b < come.length) {
        out.push({ kind: 'pair', before: gone[a]!, after: come[b]! });
        left = a + 1;
        right = b + 1;
      }
    }
  }
  return out;
}

function mergeChildren(before: ElementContent[], after: ElementContent[]): ElementContent[] {
  return pair(units(before), units(after), SIMILAR_ROW).flatMap((entry): ElementContent[] => {
    if (entry.kind === 'same') return [entry.after!];
    if (entry.kind === 'removed') return [whole(entry.before!, 'del')];
    if (entry.kind === 'added') return [whole(entry.after!, 'ins')];
    const merged = merge(entry.before!, entry.after!);
    return merged ? [merged] : [whole(entry.before!, 'del'), whole(entry.after!, 'ins')];
  });
}

/** Null when the pages are too long to compare this way. */
export async function renderedDiff(before: string, after: string, labels: RenderLabels = {}): Promise<RenderedDiff | null> {
  const [oldTree, newTree] = await Promise.all([markdownTree(before, labels), markdownTree(after, labels)]);
  return boundedText('compare', `${before}\0${after}`, () => compareTrees(oldTree, newTree, before !== after));
}

function compareTrees(oldTree: Root, newTree: Root, edited: boolean): RenderedDiff | null {
  const oldBlocks = oldTree.children.filter(isElement);
  const newBlocks = newTree.children.filter(isElement);
  if (Math.max(oldBlocks.length, newBlocks.length) > MAX_RENDERED_BLOCKS) return null;

  const blocks = pair(oldBlocks, newBlocks, SIMILAR).flatMap((entry): RenderedBlock[] => {
    if (entry.kind === 'same') return [{ kind: 'same', html: html(entry.after!) }];
    if (entry.kind === 'removed') return [{ kind: 'removed', html: html(whole(entry.before!, 'del')) }];
    if (entry.kind === 'added') return [{ kind: 'added', html: html(whole(entry.after!, 'ins')) }];
    const merged = merge(entry.before!, entry.after!);
    if (merged) return [{ kind: 'changed', html: html(merged) }];
    return [
      { kind: 'removed', html: html(whole(entry.before!, 'del')) },
      { kind: 'added', html: html(whole(entry.after!, 'ins')) },
    ];
  });
  const changes = blocks.filter((block) => block.kind !== 'same').length;
  return { blocks, changes, sourceOnly: changes === 0 && edited };
}
