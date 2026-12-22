import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { renderedDiff } from '@/lib/pages/rendered-diff';

const diff = async (before: string, after: string) => (await renderedDiff(before, after))!;
const kinds = async (before: string, after: string) => (await diff(before, after)).blocks.map((block) => block.kind);

describe('renderedDiff', () => {
  it('marks the words that changed inside a paragraph', async () => {
    const { blocks, changes } = await diff('# Title\n\nWait ten minutes.\n', '# Title\n\nWait twenty minutes.\n');
    expect(changes).toBe(1);
    expect(blocks[1]!.html).toBe(
      '<p>Wait <del class="diff-del">ten</del><ins class="diff-ins">twenty</ins> minutes.</p>',
    );
  });

  it('keeps bold and links around what it marks', async () => {
    const { blocks } = await diff('See **the old guide** now.', 'See **the new guide** now.');
    expect(blocks[0]!.html).toContain('<del class="diff-del"><strong>old</strong></del>');
    expect(blocks[0]!.html).toContain('<ins class="diff-ins"><strong>new</strong></ins>');
  });

  it('pairs a rewritten paragraph with its own, past one that was put in above it', async () => {
    const before = 'The backup runs every night at two.\n';
    const after = 'Nothing alike whatsoever here.\n\nThe backup runs every night at three.\n';
    expect(await kinds(before, after)).toEqual(['added', 'changed']);
  });

  it('compares a table by cells and a list by items', async () => {
    const table = await diff('| a | b |\n|---|---|\n| 1 | 2 |\n', '| a | b |\n|---|---|\n| 1 | 3 |\n| 4 | 5 |\n');
    expect(table.blocks).toHaveLength(1);
    expect(table.blocks[0]!.html).toContain('<del class="diff-del">2</del><ins class="diff-ins">3</ins>');
    expect(table.blocks[0]!.html).toContain('<tr class="diff-added">');

    const list = await diff('- one\n- two\n', '- one\n- two\n- three\n');
    expect(list.blocks[0]!.html).toContain('<li class="diff-added"><ins class="diff-ins">three</ins></li>');
  });

  it('compares code by lines and keeps its spaces', async () => {
    const { blocks } = await diff('```js\nif (a) {\n  b();\n}\n```\n', '```js\nif (a) {\n  c();\n}\n```\n');
    expect(blocks[0]!.html).toContain('<del class="diff-del">− ');
    expect(blocks[0]!.html).toContain('  c();');
    expect(blocks[0]!.html.match(/if \(a\)/g)).toHaveLength(1);
  });

  it('shows a changed diagram before and after', async () => {
    const fence = (body: string) => `\`\`\`mermaid\n${body}\n\`\`\`\n`;
    expect(await kinds(fence('graph TD; A-->B'), fence('graph TD; A-->C'))).toEqual(['removed', 'added']);
  });

  it('says so when only the Markdown is written differently', async () => {
    const result = await diff('*word*\n', '_word_\n');
    expect(result).toMatchObject({ changes: 0, sourceOnly: true });
  });

  it('lets no markup through and no page forge a mark', async () => {
    const { blocks } = await diff('safe\n', 'safe <img src=x onerror=alert(1)> <ins class="diff-ins">x</ins> [l](javascript:alert(1))\n');
    const html = blocks.map((block) => block.html).join('');
    expect(html).not.toMatch(/<img|onerror=alert\(1\)>|javascript:/);
    const own = await diff('~~a~~ b\n', '~~a~~ b\n\nc\n');
    expect(own.blocks[0]!.html).toBe('<p><del>a</del> b</p>');
  });

  it('handles an empty side', async () => {
    expect(await kinds('', '# New\n\ntext\n')).toEqual(['added', 'added']);
    expect(await kinds('text\n', '')).toEqual(['removed']);
  });

  it('gives a very long page back to the source view', async () => {
    expect(await renderedDiff('', 'p\n\n'.repeat(1_600))).toBeNull();
  });
});
