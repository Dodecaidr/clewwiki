/**
 * Clipboard handling for the visual editor.
 *
 * HTML pasted from a word processor, Google Docs or Confluence is parsed by
 * the editor's own schema, which is what turns it into Markdown-shaped blocks:
 * a heading stays a heading, a table stays a table, bold and italic stay
 * marks, and everything the schema has no place for — fonts, sizes, colours,
 * classes, inline styles — is simply not carried over. This module only clears
 * the debris those applications put around the content before that happens.
 */

import { isAllowedImageSource } from './schema';

/** What a paste could not carry over as it was, for the line that says so. */
export type PasteLoss = 'mergedCells' | 'cellLists' | 'nestedTables' | 'images';

/**
 * Removes clipboard markup that is never content: style sheets, metadata,
 * Word's conditional comments and `o:` namespace tags, and the wrapper Google
 * Docs puts around a whole selection. Then rewrites what Markdown has another
 * shape for: Word's lists, checklists, and tables whose cells hold more than a
 * line or span several columns.
 */
export function cleanPastedHtml(html: string, lost: (loss: PasteLoss) => void = () => undefined): string {
  // Copied out of this editor: already in the shape it takes.
  if (/\sdata-pm-slice=/.test(html)) return html;
  const clean = html
    // Style sheets and scripts: their text would otherwise be pasted as prose.
    .replace(/<(style|script|xml|title)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<meta\b[^>]*>/gi, '')
    .replace(/<link\b[^>]*>/gi, '')
    // Word's conditional comments and ordinary comments.
    .replace(/<!--\[if[^\]]*\]>[\s\S]*?<!\[endif\]-->/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    // Word's Office namespace elements (<o:p>, <w:…>) carry no text of their own.
    .replace(/<\/?(o|w|v|m):[^>]*>/gi, '');
  if (!/<(table|input|img|sup|sub)\b|mso-list|class="?sec\b/i.test(clean)) return clean;

  const { body } = new DOMParser().parseFromString(clean, 'text/html');
  // Who wrote a section, copied along with it from a page of the wiki.
  for (const extra of body.querySelectorAll('.sec-by, .knot, .heading-link')) extra.remove();
  for (const image of body.querySelectorAll('img')) {
    if (isAllowedImageSource(image.getAttribute('src') ?? '')) continue;
    image.remove();
    lost('images');
  }
  raised(body);
  wordLists(body);
  checklists(body);
  // Inner tables first, so that a table inside a cell is lines by the time the cell is read.
  for (const table of [...body.querySelectorAll('table')].reverse()) flattenTable(table, lost);
  return body.innerHTML;
}

const SUPERSCRIPT = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ';
const SUBSCRIPT = '₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎';
const PLAIN = '0123456789+-=()ni';

/** Powers and indexes in the characters there are for them, or as `x^k` and `x_k`: 10⁶ must not become 106. */
function raised(body: HTMLElement): void {
  for (const element of [...body.querySelectorAll('sup, sub')]) {
    const text = (element.textContent ?? '').trim().replace(/[−–]/g, '-');
    // A number in brackets is a footnote, and reads as one.
    if (text === '' || /^\[/.test(text) || element.querySelector('img')) continue;
    const above = element.tagName === 'SUP';
    const signs = [...text].map((char) => (PLAIN.includes(char) ? [...(above ? SUPERSCRIPT : SUBSCRIPT)][PLAIN.indexOf(char)] : undefined));
    element.replaceWith(signs.every((sign) => sign !== undefined) ? signs.join('') : `${above ? '^' : '_'}${text}`);
  }
}

/** Word writes a list as paragraphs that say `mso-list: l0 level2` and begin with their own bullet. */
function wordLists(body: HTMLElement): void {
  const levelOf = (element: Element | null): number =>
    Number(/mso-list:[^;"']*\blevel(\d+)/i.exec(element?.getAttribute('style') ?? '')?.[1] ?? 0);
  for (const first of [...body.querySelectorAll<HTMLElement>('p[style*="mso-list"], li[style*="mso-list"] > p')]) {
    if (!first.isConnected || first.closest('li') || levelOf(first) === 0) continue;
    const open: Array<{ level: number; list: HTMLElement }> = [];
    const place = body.ownerDocument.createElement('div');
    first.before(place);
    for (let item: Element | null = first; item && levelOf(item) > 0; item = place.nextElementSibling) {
      const level = levelOf(item);
      const marker = [...item.querySelectorAll<HTMLElement>('span')].find((span) => /mso-list:\s*ignore/i.test(span.getAttribute('style') ?? ''));
      const ordered = /^\s*\(?[0-9a-z]{1,5}[.)]/i.test(marker?.textContent ?? '');
      marker?.remove();
      while (open.length > 0 && open.at(-1)!.level > level) open.pop();
      if (open.at(-1)?.level !== level) {
        const list = body.ownerDocument.createElement(ordered ? 'ol' : 'ul');
        (open.at(-1)?.list.lastElementChild ?? place).append(list);
        open.push({ level, list });
      }
      const entry = body.ownerDocument.createElement('li');
      entry.append(...item.childNodes);
      open.at(-1)!.list.append(entry);
      item.remove();
    }
    place.replaceWith(...place.childNodes);
  }
}

/** A list whose items begin with a checkbox, as GitHub and this wiki draw one, is a list of tasks. */
function checklists(body: HTMLElement): void {
  const boxOf = (item: Element): Element | null => {
    const box = item.querySelector('input[type="checkbox"]');
    return box?.closest('li') === item ? box : null;
  };
  for (const list of [...body.querySelectorAll('ul')]) {
    if (![...list.children].some((item) => boxOf(item))) continue;
    // A run of tasks and a run of plain items are two lists: Markdown pages here do not mix them.
    let current: { tasks: boolean; list: HTMLElement } | null = null;
    for (const item of [...list.children]) {
      const box = boxOf(item);
      if (current?.tasks !== (box !== null)) {
        current = { tasks: box !== null, list: body.ownerDocument.createElement('ul') };
        if (current.tasks) current.list.setAttribute('data-type', 'taskList');
        list.before(current.list);
      }
      if (box) {
        item.setAttribute('data-type', 'taskItem');
        item.setAttribute('data-checked', String(box.hasAttribute('checked')));
        box.remove();
        const content = body.ownerDocument.createElement('div');
        content.append(...item.childNodes);
        item.append(content);
      }
      current!.list.append(item);
    }
    list.remove();
  }
}

const BLOCKS = 'p, div, h1, h2, h3, h4, h5, h6, blockquote, pre, ul, ol, dl, section, article, table';

/** The content of a cell as lines of text with its emphasis and links kept. */
function cellLines(cell: Element, lost: (loss: PasteLoss) => void): DocumentFragment[] {
  const { ownerDocument } = cell;
  const lines: DocumentFragment[] = [ownerDocument.createDocumentFragment()];
  const next = (): void => {
    if (lines.at(-1)!.childNodes.length > 0) lines.push(ownerDocument.createDocumentFragment());
  };
  const read = (parent: Element): void => {
    for (const node of [...parent.childNodes]) {
      if (node.nodeType !== 1) {
        // Line breaks between the tags are not lines of the cell.
        if (node.textContent?.trim() !== '' || lines.at(-1)!.childNodes.length > 0) lines.at(-1)!.append(node);
        continue;
      }
      const element = node as Element;
      if (element.tagName === 'BR') lines.push(ownerDocument.createDocumentFragment());
      else if (element.tagName === 'LI') {
        lost('cellLists');
        next();
        const list = element.parentElement;
        const number = list ? [...list.children].indexOf(element) + 1 : 1;
        lines.at(-1)!.append(list?.tagName === 'OL' ? `${number}. ` : '• ');
        read(element);
        next();
      } else if (element.matches(BLOCKS) || element.querySelector(`${BLOCKS}, li`)) {
        next();
        read(element);
        next();
      } else lines.at(-1)!.append(element);
    }
  };
  read(cell);
  const blank = (line: DocumentFragment): boolean => line.textContent?.trim() === '' && line.querySelector('img') === null;
  while (lines.length > 0 && blank(lines[0]!)) lines.shift();
  while (lines.length > 0 && blank(lines.at(-1)!)) lines.pop();
  return lines;
}

/**
 * What was copied, as the lines of one cell: that is all a Markdown cell holds.
 * Null when it is a table, which is laid over the cells, or already one line.
 */
export function htmlForCell(html: string, lost: (loss: PasteLoss) => void = () => undefined): string | null {
  const { body } = new DOMParser().parseFromString(cleanPastedHtml(html, lost), 'text/html');
  if (body.querySelector('table')) return null;
  const lines = cellLines(body, lost);
  if (lines.length < 2 && !body.querySelector('li')) return null;
  const line = body.ownerDocument.createElement('p');
  lines.forEach((content, index) => line.append(...(index > 0 ? [body.ownerDocument.createElement('br')] : []), content));
  return line.outerHTML;
}

/** Most columns a merged cell is laid out over; a spreadsheet can claim thousands. */
const MAX_SPAN = 200;

/** One cell per column, one paragraph per cell, headers in the first row: what a Markdown table is. */
function flattenTable(table: HTMLTableElement, lost: (loss: PasteLoss) => void): void {
  const { ownerDocument } = table;
  const outer = table.parentElement?.closest('td, th');
  if (table.caption) {
    const caption = ownerDocument.createElement('p');
    caption.append(...table.caption.childNodes);
    table.before(caption);
    table.caption.remove();
  }
  const rows = [...table.rows];
  if (rows.length === 0) return;
  const grid: Array<Array<HTMLElement | undefined>> = rows.map(() => []);
  rows.forEach((row, y) => {
    let x = 0;
    for (const cell of [...row.cells]) {
      while (grid[y]![x]) x += 1;
      const across = Math.min(MAX_SPAN, Math.max(1, cell.colSpan || 1));
      const down = Math.min(rows.length - y, Math.max(1, cell.rowSpan || 1));
      if (across > 1 || down > 1) lost('mergedCells');
      const lines = cellLines(cell, lost);
      for (let dy = 0; dy < down; dy += 1) {
        for (let dx = 0; dx < across; dx += 1) {
          const made = ownerDocument.createElement(y + dy === 0 ? 'th' : 'td');
          const align = cell.getAttribute('align') ?? cell.style.textAlign;
          if (align) made.setAttribute('align', align);
          if (dy === 0 && dx === 0) {
            const line = ownerDocument.createElement('p');
            lines.forEach((content, index) => line.append(...(index > 0 ? [ownerDocument.createElement('br')] : []), content));
            made.append(line);
          }
          grid[y + dy]![x + dx] = made;
        }
      }
      x += across;
    }
  });
  if (outer) {
    lost('nestedTables');
    const place = ownerDocument.createElement('div');
    for (const cells of grid) {
      const row = ownerDocument.createElement('div');
      cells.forEach((cell, index) => {
        if (index > 0) row.append(', ');
        row.append((cell?.textContent ?? '').trim());
      });
      place.append(row);
    }
    table.replaceWith(place);
    return;
  }
  const width = Math.max(...grid.map((cells) => cells.length));
  const made = ownerDocument.createElement('table');
  grid.forEach((cells, y) => {
    const row = ownerDocument.createElement('tr');
    for (let x = 0; x < width; x += 1) row.append(cells[x] ?? ownerDocument.createElement(y === 0 ? 'th' : 'td'));
    made.append(row);
  });
  table.replaceWith(made);
}

/** Lines divided by tabs, as a spreadsheet leaves them when it leaves no HTML, as a table. */
export function tableFromTabs(text: string): string | null {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
  const width = lines[0]!.split('\t').length;
  if (width < 2 || lines.length > 5_000 || !lines.every((line) => line.split('\t').length === width)) return null;
  const escape = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const rows = lines.map((line, y) =>
    line.split('\t').map((cell) => (y === 0 ? `<th><p>${escape(cell)}</p></th>` : `<td><p>${escape(cell)}</p></td>`)).join(''),
  );
  return `<table>${rows.map((row) => `<tr>${row}</tr>`).join('')}</table>`;
}

/**
 * Plain text that is worth reading as Markdown rather than as lines of prose:
 * it has a heading, a list, a table, a fence or a quote at the start of a line.
 * Pasting an agent's answer should give the answer's structure, not its
 * punctuation.
 */
export function looksLikeMarkdown(text: string): boolean {
  if (text.length > 1_000_000) return false;
  const patterns = [
    /^#{1,6}\s+\S/m,
    /^\s*[-*+]\s+(\[[ xX]\]\s+)?\S/m,
    /^\s*\d+[.)]\s+\S/m,
    /^\s*\|.*\|\s*$/m,
    /^\s*(```|~~~)/m,
    /^\s*>\s?/m,
    /\*\*[^*\n]+\*\*/,
    /\[[^\]\n]+\]\([^)\s]+\)/,
  ];
  // One line that is a link and nothing else is asked for as a link.
  if (/^\s*!?\[[^\]\n]+\]\((https?:\/\/|mailto:|\/)[^)\s]+\)\s*$/.test(text)) return true;
  const hits = patterns.filter((pattern) => pattern.test(text)).length;
  return hits >= 1 && text.includes('\n') ? true : hits >= 2;
}
