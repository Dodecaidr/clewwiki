import { CALLOUT_MARKER, CALLOUT_TITLES } from '@clewwiki/content/callouts';
import type { CalloutKind } from '@clewwiki/content/callouts';
import {
  buildChartTree,
  CHART_SVG_ATTRIBUTES,
  CHART_SVG_TAGS,
  parseChartSource,
} from '@clewwiki/content/chart';
import type { ChartSvgNode, ContentIssue } from '@clewwiki/content/chart';
import { find, svg } from 'property-information';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import type { Options as SanitizeSchema } from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { visit } from 'unist-util-visit';
import type { Element, ElementContent, Nodes, Properties, Root } from 'hast';
import type { Root as MdastRoot } from 'mdast';

import { boundedText } from '../bounded';
import { splitMentions } from '../mentions/parse';
import type { MentionLinker } from '../mentions/service';
import type { IssueLinker } from '../trackers/settings';
import { headingWords, uniqueNames } from './section-edit';

/**
 * Markdown rendering.
 *
 * Page bodies are content written by people and agents, and are treated as
 * data throughout: the pipeline never executes anything it finds, and raw HTML
 * in a body is not passed through — `remark-rehype` drops it and
 * `rehype-sanitize` removes anything that survived. One renderer serves the
 * page view, the editor preview and the HTML export, so the three cannot drift.
 *
 * Three block types get more than the default rendering:
 *
 * - ```` ```mermaid ```` fences become `<pre class="mermaid">` for the browser
 *   to draw, after sanitisation (as before);
 * - ```` ```chart ```` fences are validated and drawn as inline SVG on the
 *   server, *before* sanitisation, so the SVG passes through the sanitiser on
 *   an allowlist of exactly the elements and attributes the chart renderer
 *   emits — an invalid block becomes an error box naming the problem;
 * - blockquotes that open with a GitHub alert marker (`> [!WARNING]`) become
 *   styled callouts, after sanitisation, the way the Mermaid rewrite works.
 */

export const MERMAID_CLASS = 'mermaid';
const MERMAID_LANGUAGE_CLASS = 'language-mermaid';
const CHART_LANGUAGE_CLASS = 'language-chart';

export interface RenderLabels {
  /** Titles shown on callouts, by kind. English when not given. */
  callouts?: Partial<Record<CalloutKind, string>>;
  /** Heading of the box shown in place of an invalid chart. */
  chartInvalid?: string;
  /** Said after a link to a page that was deleted. */
  goneLink?: string;
}

/** Whether a link leads to a page of this wiki that is no longer there. */
export type GoneLinks = (href: string) => boolean;

function classListOf(node: Element): string[] {
  const value: unknown = node.properties?.className;
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === 'string') return value.split(/\s+/).filter(Boolean);
  return [];
}

function textOf(node: Nodes): string {
  if (node.type === 'text') return node.value;
  if ('children' in node) {
    return node.children.map((child) => textOf(child)).join('');
  }
  return '';
}

function fencedCode(node: Element, languageClass: string): Element | null {
  if (node.tagName !== 'pre') return null;
  const code = node.children.find(
    (child): child is Element => child.type === 'element' && child.tagName === 'code',
  );
  return code && classListOf(code).includes(languageClass) ? code : null;
}

/**
 * Rewrites ```mermaid fences into `<pre class="mermaid">` holding the diagram
 * source verbatim, which is the element the client renderer looks for.
 *
 * It runs *after* sanitisation on purpose. The class is added by us rather
 * than carried over from the document, so no sanitiser allowance has to be
 * widened to let it through, and the block's content stays a text node.
 */
function rehypeMermaid() {
  return (tree: Root): void => {
    visit(tree, 'element', (node: Element) => {
      const code = fencedCode(node, MERMAID_LANGUAGE_CLASS);
      if (!code) return;
      node.properties = { className: [MERMAID_CLASS] };
      node.children = [{ type: 'text', value: textOf(code).replace(/\n$/, '') }];
    });
  };
}

/** The renderer's element tree as HTML syntax-tree nodes, property names resolved for SVG. */
export function chartTreeToHast(node: ChartSvgNode): Element {
  const properties: Properties = {};
  for (const [attribute, value] of Object.entries(node.attrs)) {
    if (value === undefined) continue;
    const { property } = find(svg, attribute);
    properties[property] = attribute === 'class' ? value.split(/\s+/) : value;
  }
  return {
    type: 'element',
    tagName: node.tag,
    properties,
    children: node.children.map(
      (child): ElementContent =>
        typeof child === 'string' ? { type: 'text', value: child } : chartTreeToHast(child),
    ),
  };
}

function chartErrorBox(errors: ContentIssue[], source: string, heading: string): Element {
  return {
    type: 'element',
    tagName: 'div',
    properties: { className: ['chart-error'] },
    children: [
      { type: 'element', tagName: 'p', properties: {}, children: [{ type: 'element', tagName: 'strong', properties: {}, children: [{ type: 'text', value: heading }] }] },
      {
        type: 'element',
        tagName: 'ul',
        properties: {},
        children: errors.map((error) => ({
          type: 'element',
          tagName: 'li',
          properties: {},
          children: [
            ...(error.path
              ? [
                  { type: 'element', tagName: 'code', properties: {}, children: [{ type: 'text', value: error.path }] } as Element,
                  { type: 'text', value: ' — ' } as const,
                ]
              : []),
            { type: 'text', value: error.message },
          ],
        })),
      },
      {
        type: 'element',
        tagName: 'pre',
        properties: {},
        children: [{ type: 'element', tagName: 'code', properties: {}, children: [{ type: 'text', value: source }] }],
      },
    ],
  };
}

/**
 * Draws ```chart fences as SVG. Runs before the sanitiser, so what it produces
 * is held to the same allowlist as everything else in the body.
 */
function rehypeCharts(labels: RenderLabels) {
  return (tree: Root): void => {
    visit(tree, 'element', (node: Element, index, parent) => {
      const code = fencedCode(node, CHART_LANGUAGE_CLASS);
      if (!code || !parent || index === undefined) return;
      const source = textOf(code).replace(/\n$/, '');
      const result = parseChartSource(source);
      const replacement: Element = result.ok
        ? {
            type: 'element',
            tagName: 'div',
            properties: { className: ['chart-block'] },
            children: [chartTreeToHast(buildChartTree(result.spec))],
          }
        : chartErrorBox(result.errors, source, labels.chartInvalid ?? 'This chart block is not valid');
      parent.children[index] = replacement;
    });
  };
}

/**
 * Turns `> [!KIND]` blockquotes into callouts. After sanitisation, like the
 * Mermaid rewrite: the classes are ours, not the document's.
 */
function rehypeCallouts(labels: RenderLabels) {
  return (tree: Root): void => {
    visit(tree, 'element', (node: Element) => {
      if (node.tagName !== 'blockquote') return;
      const first = node.children.find((child): child is Element => child.type === 'element');
      if (!first || first.tagName !== 'p') return;
      const lead = first.children[0];
      if (!lead || lead.type !== 'text') return;
      const match = CALLOUT_MARKER.exec(lead.value);
      if (!match?.[1]) return;

      const kind = match[1].toUpperCase() as CalloutKind;
      lead.value = lead.value.slice(match[0].length);
      if (lead.value === '') first.children.shift();
      if (first.children.length === 0) {
        node.children.splice(node.children.indexOf(first), 1);
      }

      node.tagName = 'div';
      node.properties = { className: ['callout', `callout-${kind.toLowerCase()}`] };
      node.children.unshift(
        { type: 'text', value: '\n' },
        {
          type: 'element',
          tagName: 'p',
          properties: { className: ['callout-title'] },
          children: [{ type: 'text', value: labels.callouts?.[kind] ?? CALLOUT_TITLES[kind] }],
        },
      );
    });
  };
}

/** What `renderMarkdown` is told about a body's blocks when asked to mark them. */
export interface BlockMarks {
  /** First line of each commentable block, in order — `splitParagraphs` of the same body. */
  startLines: readonly number[];
  /** Unresolved comment threads per block index. */
  openThreads?: ReadonlyMap<number, number>;
}

/**
 * Marks the elements a comment can be attached to with `data-block`, and those
 * that carry unresolved comments with `data-comments`.
 *
 * It runs after the sanitiser, so these two attributes exist only where this
 * function put them: nothing written into a page body can produce or forge one.
 * An element is matched to a block by the source line it starts on — positions
 * survive the whole pipeline — and an element the pipeline built from nothing,
 * such as a rendered chart, simply has no mark and cannot be commented on from
 * the rendered page.
 */
function rehypeBlockMarks() {
  return (tree: Root, file: { data: Record<string, unknown> }): void => {
    const marks = file.data.blockMarks as BlockMarks | undefined;
    if (!marks) return;
    const indexByLine = new Map(marks.startLines.map((line, index) => [line, index]));

    const mark = (node: ElementContent | Root['children'][number]): void => {
      if (node.type !== 'element') return;
      const line = node.position?.start.line;
      const index = line === undefined ? undefined : indexByLine.get(line);
      if (index === undefined) return;
      node.properties = { ...node.properties, dataBlock: String(index) };
      const open = marks.openThreads?.get(index) ?? 0;
      if (open > 0) node.properties.dataComments = String(open);
    };

    for (const node of tree.children) {
      if (node.type === 'element' && (node.tagName === 'ul' || node.tagName === 'ol')) {
        // A list is commented on item by item, as `splitParagraphs` splits it.
        for (const item of node.children) mark(item);
      } else {
        mark(node);
      }
    }
  };
}

export interface OutlineEntry {
  id: string;
  /** 1 to 4, the level of the heading. */
  depth: number;
  text: string;
}

/** Asks for headings that can be linked to; `entries` is filled in as the page is rendered. */
export interface Outline {
  /** What the link beside a heading is called. */
  linkLabel: string;
  entries: OutlineEntry[];
}

/** The start of every heading's id, so that none can be the id of a part of the interface. */
const HEADING_ID = 'h-';

/**
 * Gives the headings of a page an address and a link to it. After sanitising:
 * the ids are made here from the heading's own words, and the link is empty —
 * its sign is drawn by the style sheet — so the heading's text stays its text.
 */
function rehypeOutline() {
  return (tree: Root, file: { data: Record<string, unknown> }): void => {
    const outline = file.data.outline as Outline | undefined;
    if (!outline) return;
    const name = uniqueNames();
    for (const node of tree.children) {
      const depth = node.type === 'element' ? Number(/^h([1-4])$/.exec(node.tagName)?.[1] ?? 0) : 0;
      if (node.type !== 'element' || depth === 0) continue;
      const text = textOf(node).replace(/\s+/g, ' ').trim();
      if (text === '') continue;
      const id = `${HEADING_ID}${name(headingWords(text))}`;
      node.properties = { ...node.properties, id };
      node.children.push({
        type: 'element',
        tagName: 'a',
        properties: { href: `#${id}`, className: ['heading-link'], ariaLabel: outline.linkLabel, title: outline.linkLabel },
        children: [],
      });
      outline.entries.push({ id, depth, text });
    }
  };
}

/** Who last changed a section, as the page view writes it beside the heading. */
export interface SectionByline {
  type: 'user' | 'agent';
  /** One or two letters in the mark. */
  mark: string;
  /** What the mark says by its shape, for those who do not see it: "agent". */
  spoken?: string;
  /** "Dana, yesterday" — shown as text, never as markup. */
  text: string;
}

/** Asks for the body to be laid out in sections. */
export interface SectionLayout {
  /** By the line of the body the section's heading is on. */
  bylines: ReadonlyMap<number, SectionByline>;
  /** Headings of this depth and above start a section. */
  depth: number;
}

const element = (tagName: string, className: string[], children: ElementContent[], more: Properties = {}): Element => ({
  type: 'element',
  tagName,
  properties: { className, ...more },
  children,
});

/** A picture alone in its paragraph shows its title under it, instead of in a tooltip nobody finds. */
function rehypeFigures() {
  return (tree: Root): void => {
    for (const node of tree.children) {
      if (node.type !== 'element' || node.tagName !== 'p') continue;
      const inside = node.children.filter((child) => child.type !== 'text' || child.value.trim() !== '');
      const [image] = inside;
      if (inside.length !== 1 || image?.type !== 'element' || image.tagName !== 'img') continue;
      const { title, ...rest } = image.properties;
      if (typeof title !== 'string' || title.trim() === '') continue;
      image.properties = rest;
      node.tagName = 'figure';
      node.children = [image, { type: 'element', tagName: 'figcaption', properties: {}, children: [{ type: 'text', value: title }] }];
    }
  };
}

/**
 * Cuts the body into sections: the heading and who changed it last on one
 * side, the text on the other. Runs last, on what is already sanitised and
 * marked, and only for the page view: the export and the preview stay flat.
 */
function rehypeSections() {
  return (tree: Root, file: { data: Record<string, unknown> }): void => {
    const layout = file.data.sections as SectionLayout | undefined;
    if (!layout) return;
    const sections: Array<{ heading: Element | null; content: ElementContent[] }> = [{ heading: null, content: [] }];
    for (const node of tree.children) {
      if (node.type === 'doctype') continue;
      const depth = node.type === 'element' ? Number(/^h([1-6])$/.exec(node.tagName)?.[1] ?? 0) : 0;
      if (node.type === 'element' && depth > 0 && depth <= layout.depth) sections.push({ heading: node, content: [] });
      else if (node.type === 'element' && node.tagName === 'table') {
        sections.at(-1)?.content.push(element('div', ['table-scroll'], [node]));
      } else sections.at(-1)?.content.push(node);
    }
    tree.children = sections
      .filter(({ heading, content }) => heading !== null || content.some((node) => node.type === 'element'))
      .map(({ heading, content }) => {
        const main = element('div', ['sec-main'], content);
        if (heading === null) return element('div', ['sec', 'sec-lead'], [element('div', ['sec-side'], []), main]);
        const by = layout.bylines.get(heading.position?.start.line ?? -1);
        const side = element('div', ['sec-side'], [heading]);
        if (by) {
          side.children.push(
            element('p', ['sec-by'], [
              element('span', ['mark', `mark-${by.type}`], [{ type: 'text', value: by.mark }], { ariaHidden: 'true' }),
              element('span', ['sec-by-text'], [
                ...(by.spoken ? [element('span', ['sr-only'], [{ type: 'text', value: `${by.spoken} ` }])] : []),
                { type: 'text', value: by.text },
              ]),
            ]),
          );
        }
        return element('section', ['sec'], [
          element('span', ['knot', `knot-${by?.type ?? 'user'}`], [], { ariaHidden: 'true' }),
          side,
          main,
        ]);
      });
  };
}

/** Pieces of a text node: plain words, or a link to put in their place. */
type TextPiece = { text: string; href?: string; className?: string; external?: boolean };

/** Rewrites the text of a page into words and links. What is inside links, code and pre stays as written. */
function linkText(tree: Root, cut: (value: string) => TextPiece[]): void {
  const skip = new Set(['a', 'code', 'pre', 'script', 'style']);
  const walk = (parent: Root | Element): void => {
    parent.children = parent.children.flatMap((child): Root['children'] => {
      if (child.type === 'element' && !skip.has(child.tagName)) walk(child);
      if (child.type !== 'text') return [child];
      const pieces = cut(child.value);
      if (!pieces.some((piece) => piece.href !== undefined)) return [child];
      return pieces.map((piece) =>
        piece.href === undefined
          ? { type: 'text', value: piece.text }
          : {
              type: 'element',
              tagName: 'a',
              properties: {
                href: piece.href,
                className: [piece.className ?? ''],
                ...(piece.external ? { rel: ['noopener', 'noreferrer'] } : {}),
              },
              children: [{ type: 'text', value: piece.text }],
            },
      );
    }) as typeof parent.children;
  };
  walk(tree);
}

/**
 * Turns issue keys in text — `MAC-42` — into links to the tracker that owns
 * them, from the organization's tracker settings. Runs after sanitising: the
 * links it adds are built here from an administrator's `https:` address, not
 * taken from the page.
 */
function rehypeIssueLinks() {
  return (tree: Root, file: { data: Record<string, unknown> }): void => {
    const linker = file.data.issueLinker as IssueLinker | undefined;
    if (!linker) return;
    linkText(tree, (value) => {
      const pieces: TextPiece[] = [];
      let last = 0;
      for (const match of value.matchAll(new RegExp(linker.pattern.source, 'g'))) {
        const href = linker.href(match[0]);
        if (!href) continue;
        if (match.index > last) pieces.push({ text: value.slice(last, match.index) });
        pieces.push({ text: match[0], href, className: 'issue-link', external: true });
        last = match.index + match[0].length;
      }
      if (last < value.length) pieces.push({ text: value.slice(last) });
      return pieces;
    });
  };
}

/** Turns `@name` into a link to that person or agent, when there is one. After sanitising, as above. */
function rehypeMentionLinks() {
  return (tree: Root, file: { data: Record<string, unknown> }): void => {
    const linker = file.data.mentionLinker as MentionLinker | undefined;
    if (!linker) return;
    linkText(tree, (value) =>
      splitMentions(value).map((part) => {
        const href = part.name === null ? null : linker(part.name);
        return href === null ? { text: part.text } : { text: `@${part.name}`, href, className: 'mention-link' };
      }),
    );
  };
}

/** Says after a link that the page it leads to was deleted, before somebody follows it to find out. */
function rehypeGoneLinks(labels: RenderLabels) {
  return (tree: Root, file: { data: Record<string, unknown> }): void => {
    const gone = file.data.goneLinks as GoneLinks | undefined;
    if (!gone) return;
    visit(tree, 'element', (node: Element, index, parent) => {
      const href = node.properties.href;
      if (node.tagName !== 'a' || typeof href !== 'string' || !parent || index === undefined || !gone(href)) return;
      node.properties.className = [...classListOf(node), 'gone-link'];
      const note = element('span', ['gone-note'], [{ type: 'text', value: ` (${labels.goneLink ?? 'page deleted'})` }]);
      parent.children.splice(index + 1, 0, note);
      return index + 2;
    });
  };
}

const svgProperties = [...new Set(CHART_SVG_ATTRIBUTES.map((attribute) => find(svg, attribute).property))];

/**
 * The sanitiser schema: GitHub's defaults, plus exactly what the chart
 * renderer emits and nothing more. No SVG element that can carry a link, a
 * script, a style sheet, an animation or foreign content is on the list, and
 * no attribute that takes a URL or an event handler; `class` on chart
 * elements is limited to the renderer's own `chart…` names.
 */
export const sanitizeSchema: SanitizeSchema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), ...CHART_SVG_TAGS],
  attributes: {
    ...defaultSchema.attributes,
    div: [
      ...(defaultSchema.attributes?.div ?? []),
      ['className', 'chart-block', 'chart-error'],
    ],
    ...Object.fromEntries(
      CHART_SVG_TAGS.map((tag) => [
        tag,
        svgProperties.map((property) =>
          property === 'className' ? (['className', /^chart(?:-[a-z0-9]+)*$/] as [string, RegExp]) : property,
        ),
      ]),
    ),
  },
};

/** `<br>` inside a table cell: the only way Markdown has to start a line there, and the only tag that is drawn. */
function remarkCellBreaks() {
  return (tree: MdastRoot): void => {
    visit(tree, 'tableCell', (cell) => {
      visit(cell, 'html', (node, index, parent) => {
        if (parent && index !== undefined && /^<br\s*\/?>$/i.test(node.value)) parent.children[index] = { type: 'break' };
      });
    });
  };
}

function createProcessor(labels: RenderLabels) {
  return (
    unified()
      .use(remarkParse)
      .use(remarkGfm)
      // `allowDangerousHtml` is deliberately absent: raw HTML written into a page
      // body is content, not markup, and never becomes part of the output tree.
      // A line break in a table cell is the one exception.
      .use(remarkCellBreaks)
      .use(remarkRehype)
      .use(rehypeCharts, labels)
      .use(rehypeSanitize, sanitizeSchema)
      .use(rehypeMermaid)
      .use(rehypeCallouts, labels)
      .use(rehypeBlockMarks)
      .use(rehypeFigures)
      .use(rehypeIssueLinks)
      .use(rehypeMentionLinks)
      .use(rehypeGoneLinks, labels)
      .use(rehypeOutline)
      .use(rehypeSections)
      .use(rehypeStringify)
      .freeze()
  );
}

const processors = new Map<string, ReturnType<typeof createProcessor>>();

function processorFor(labels: RenderLabels) {
  const key = JSON.stringify(labels);
  let processor = processors.get(key);
  if (!processor) {
    processor = createProcessor(labels);
    // One per interface language in practice; the cap keeps a bug from
    // turning the cache into a leak.
    if (processors.size > 16) processors.clear();
    processors.set(key, processor);
  }
  return processor;
}

/** A body that takes too long to draw, stored before such bodies were refused. */
const asWritten = (body: string) => `<pre><code>${escapeHtml(body)}</code></pre>`;

/**
 * Renders a page body to sanitised HTML. With `blockMarks`, the elements a
 * comment can be attached to are marked for the page view; every other caller —
 * the export, a preview, a skill — gets the same HTML as before.
 */
export async function renderMarkdown(
  body: string,
  labels: RenderLabels = {},
  blockMarks?: BlockMarks,
  issueLinker?: IssueLinker | null,
  mentionLinker?: MentionLinker | null,
  outline?: Outline,
  sections?: SectionLayout,
  goneLinks?: GoneLinks | null,
): Promise<string> {
  const data: Record<string, unknown> = {};
  if (blockMarks) data.blockMarks = blockMarks;
  if (issueLinker) data.issueLinker = issueLinker;
  if (mentionLinker) data.mentionLinker = mentionLinker;
  if (outline) data.outline = outline;
  if (sections) data.sections = sections;
  if (goneLinks) data.goneLinks = goneLinks;
  return boundedText('markdown', body, () => String(processorFor(labels).processSync({ value: body, data }))) ?? asWritten(body);
}

/** A body as the sanitised tree `renderMarkdown` would write out, for comparing two of them. */
export async function markdownTree(body: string, labels: RenderLabels = {}): Promise<Root> {
  const processor = processorFor(labels);
  const tree = boundedText('markdown', body, () => processor.runSync(processor.parse(body)) as Root);
  if (tree) return tree;
  const code: Element = { type: 'element', tagName: 'code', properties: {}, children: [{ type: 'text', value: body }] };
  return { type: 'root', children: [{ type: 'element', tagName: 'pre', properties: {}, children: [code] }] };
}

/** Draws a body for as long as it takes. The caller sets the limit, see `../bounded`. */
export function drawUnbounded(body: string): string {
  return String(processorFor({}).processSync(body));
}

/** Writes out part of such a tree. */
export function treeToHtml(children: Root['children']): string {
  return unified().use(rehypeStringify).stringify({ type: 'root', children });
}

/** True when a body contains at least one Mermaid fence. */
export function containsMermaid(body: string): boolean {
  return /^[ \t]*```+[ \t]*mermaid\b/m.test(body);
}

/** Minimal HTML escaping, for the places a value is interpolated by hand. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Every heading one level down, for a text shown under a title that is not part
 * of it: a `SKILL.md` opens with a heading of its own, and a screen has one name.
 */
export function lowerHeadings(html: string): string {
  return html.replace(/<(\/?)h([1-5])(?=[\s>])/g, (_, slash: string, level: string) => `<${slash}h${Number(level) + 1}`);
}
