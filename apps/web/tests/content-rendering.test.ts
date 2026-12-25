import { CHART_EXAMPLES, chartExampleBlock } from '@clewwiki/content/chart';
import rehypeSanitize from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import { unified } from 'unified';
import type { Element, Root } from 'hast';
import { describe, expect, it } from 'vitest';

import { renderMarkdown, sanitizeSchema } from '@/lib/pages/markdown';

describe('a body the parser would choke on', () => {
  it('is shown as it was written', async () => {
    const html = await renderMarkdown(`<b>${'*a_'.repeat(300_000)}`);
    expect(html.startsWith('<pre><code>&lt;b&gt;*a_')).toBe(true);
  });
});

describe('callouts', () => {
  it.each([
    ['NOTE', 'callout-note', 'Note'],
    ['TIP', 'callout-tip', 'Tip'],
    ['IMPORTANT', 'callout-important', 'Important'],
    ['WARNING', 'callout-warning', 'Warning'],
    ['CAUTION', 'callout-caution', 'Caution'],
  ])('renders > [!%s] as a styled callout', async (kind, className, title) => {
    const html = await renderMarkdown(`> [!${kind}]\n> Claims expire after **ten** minutes.`);
    expect(html).toContain(`<div class="callout ${className}">`);
    expect(html).toContain(`<p class="callout-title">${title}</p>`);
    expect(html).toContain('<p>Claims expire after <strong>ten</strong> minutes.</p>');
    expect(html).not.toContain('[!');
    expect(html).not.toContain('<blockquote>');
  });

  it('accepts the marker in any case and uses translated titles', async () => {
    const html = await renderMarkdown('> [!warning]\n> Осторожно', { callouts: { WARNING: 'Внимание' } });
    expect(html).toContain('<p class="callout-title">Внимание</p>');
  });

  it('leaves an ordinary quote, and an unknown marker, as a blockquote', async () => {
    expect(await renderMarkdown('> just a quote')).toContain('<blockquote>');
    expect(await renderMarkdown('> [!NOPE]\n> text')).toContain('<blockquote>');
    expect(await renderMarkdown('> [!NOTE] inline text')).toContain('<blockquote>');
  });
});

describe('chart blocks', () => {
  it('renders a valid chart as inline SVG with its title and description', async () => {
    const html = await renderMarkdown(chartExampleBlock('bar'));
    expect(html).toContain('<div class="chart-block"><svg class="chart chart-bar" viewBox="0 0 640 360" role="img">');
    expect(html).toContain(`<title>${CHART_EXAMPLES.bar.title}</title>`);
    expect(html).toContain('<desc>');
    expect(html).not.toContain('language-chart');
    // An inline SVG in HTML needs no namespace, and the export must reference nothing outside itself.
    expect(html).not.toMatch(/https?:\/\//);
  });

  it('keeps the presentation attributes and classes the stylesheet relies on', async () => {
    const html = await renderMarkdown(chartExampleBlock('line'));
    expect(html).toContain('stroke-width="2"');
    expect(html).toContain('stroke-linejoin="round"');
    expect(html).toContain('class="chart-stroke-1"');
    expect(html).toContain('text-anchor="end"');
  });

  it('shows an error box naming the problem for an invalid chart', async () => {
    const html = await renderMarkdown(
      '```chart\n{"type": "bar", "x": ["a", "b"], "series": [{"name": "s", "data": [1]}]}\n```',
      { chartInvalid: 'Диаграмма с ошибкой' },
    );
    expect(html).toContain('<div class="chart-error">');
    expect(html).toContain('<strong>Диаграмма с ошибкой</strong>');
    expect(html).toContain('<code>series.0.data</code>');
    expect(html).not.toContain('<svg');
  });

  it('escapes markup written into chart labels', async () => {
    const spec = { type: 'bar', title: '<img src=x onerror=alert(1)>', x: ['<script>alert(1)</script>'], series: [{ name: 's', data: [1] }] };
    const html = await renderMarkdown(`\`\`\`chart\n${JSON.stringify(spec)}\n\`\`\``);
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<script');
    expect(html).toContain('&#x3C;script>');
  });

  it('renders a chart nested in a list', async () => {
    const html = await renderMarkdown(`- item\n\n  ${chartExampleBlock('pie').split('\n').join('\n  ')}`);
    expect(html).toContain('<svg class="chart chart-pie"');
  });
});

describe('sanitiser allowlist for chart SVG', () => {
  function sanitize(tree: Root): string {
    const processor = unified().use(rehypeSanitize, sanitizeSchema).use(rehypeStringify);
    return processor.stringify(processor.runSync(tree) as Root);
  }

  function svgWith(...children: Element[]): Root {
    return {
      type: 'root',
      children: [
        {
          type: 'element',
          tagName: 'svg',
          properties: { className: ['chart'], viewBox: '0 0 10 10', role: 'img', onLoad: 'alert(1)' },
          children,
        },
      ],
    };
  }

  const element = (tagName: string, properties: Element['properties'], children: Element['children'] = []): Element => ({
    type: 'element',
    tagName,
    properties,
    children,
  });

  it('strips script, event handlers, foreignObject, style, animation and links', () => {
    const html = sanitize(
      svgWith(
        element('script', {}, [{ type: 'text', value: 'alert(1)' }]),
        element('rect', { width: '5', height: '5', onClick: 'alert(1)', onMouseOver: 'alert(1)' }),
        element('foreignObject', {}, [element('iframe', { src: 'https://evil.example' })]),
        element('style', {}, [{ type: 'text', value: 'rect { fill: red }' }]),
        element('animate', { attributeName: 'href', to: 'javascript:alert(1)' }),
        element('set', { attributeName: 'href', to: 'javascript:alert(1)' }),
        element('a', { href: 'javascript:alert(1)' }, [element('text', { x: '1' }, [{ type: 'text', value: 'x' }])]),
        element('use', { href: 'javascript:alert(1)', xLinkHref: 'javascript:alert(1)' }),
        element('image', { href: 'https://evil.example/x.png' }),
        element('path', { d: 'M0 0', style: 'fill: url(javascript:alert(1))', className: ['evil', 'chart-fill-1'] }),
      ),
    );
    expect(html).not.toMatch(/<script|alert\(1\)|onload|onclick|onmouseover|foreignobject|iframe|<style|<animate|<set|<use|<image|javascript:|style=|evil/i);
    expect(html).toContain('<svg class="chart" viewBox="0 0 10 10" role="img">');
    expect(html).toContain('<rect width="5" height="5"></rect>');
  });

  it('refuses class names that are not the renderer\'s own', () => {
    const html = sanitize(svgWith(element('g', { className: ['callout'] }), element('g', { className: ['chart-series'] })));
    expect(html).not.toContain('callout');
    expect(html).toContain('<g class="chart-series"></g>');
  });

  it('still drops raw HTML and SVG written directly into a body', async () => {
    const html = await renderMarkdown('<svg onload="alert(1)"><script>alert(1)</script></svg>\n\n<div class="chart-block">x</div>');
    expect(html).not.toContain('<svg');
    expect(html).not.toContain('chart-block');
  });
});

describe('block marks', () => {
  const body = [
    '# Title',
    '',
    'First paragraph.',
    '',
    '- one',
    '- two',
    '',
    '> [!NOTE]',
    '> A callout.',
    '',
    '| a | b |',
    '| - | - |',
    '| 1 | 2 |',
    '',
  ].join('\n');

  it('marks each commentable element with its block index, list items one by one', async () => {
    const { splitParagraphs } = await import('@clewwiki/content/paragraphs');
    const blocks = splitParagraphs(body);
    const html = await renderMarkdown(body, {}, {
      startLines: blocks.map((block) => block.startLine),
      openThreads: new Map([[1, 2]]),
    });
    expect(html).toContain('<h1 data-block="0">Title</h1>');
    expect(html).toContain('<p data-block="1" data-comments="2">First paragraph.</p>');
    expect(html).toContain('<li data-block="2">one</li>');
    expect(html).toContain('<li data-block="3">two</li>');
    expect(html).toMatch(/<div class="callout callout-note" data-block="4">/);
    expect(html).toMatch(/<table data-block="5">/);
    expect(html.match(/data-block=/g)).toHaveLength(blocks.length);
  });

  it('leaves the output untouched when not asked, and cannot be forged from a body', async () => {
    expect(await renderMarkdown(body)).not.toContain('data-block');
    const forged = await renderMarkdown('<p data-block="9" data-comments="3">x</p>\n\n<div data-block="1">y</div>');
    expect(forged).not.toContain('data-block');
    expect(forged).not.toContain('data-comments');
  });
});

describe('a picture with a caption', () => {
  it('shows it under the picture, as text', async () => {
    expect(await renderMarkdown('![Graph](/a.png "Load on <b>Monday</b>")')).toBe(
      '<figure><img src="/a.png" alt="Graph"><figcaption>Load on &#x3C;b>Monday&#x3C;/b></figcaption></figure>',
    );
  });

  it('is left alone without one, and inside a sentence', async () => {
    expect(await renderMarkdown('![Graph](/a.png)')).not.toContain('figure');
    expect(await renderMarkdown('See ![Graph](/a.png "Load")')).toContain('title="Load"');
  });
});
