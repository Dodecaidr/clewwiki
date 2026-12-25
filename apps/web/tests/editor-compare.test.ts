import { describe, expect, it } from 'vitest';

import { chosenText, compareTexts } from '@/components/editor/compare';

const base = '# Page\n\n## One\n\nFirst.\n\n## Two\n\nSecond.\n';
const places = (parts: ReturnType<typeof compareTexts>) => parts.filter((part) => !('same' in part));

describe('two texts that grew from one page', () => {
  it('are one place when only one of them changed, and that one is preferred', () => {
    const mine = base.replace('First.', 'First, mine.');
    const parts = compareTexts(base, mine, base);
    expect(places(parts)).toHaveLength(1);
    expect(chosenText(parts, new Map())).toBe(mine);

    const theirs = base.replace('Second.', 'Second, theirs.');
    expect(chosenText(compareTexts(base, base, theirs), new Map())).toBe(theirs);
  });

  it('keep both changes made in different places', () => {
    const mine = base.replace('First.', 'First, mine.');
    const theirs = base.replace('Second.', 'Second, theirs.');
    const parts = compareTexts(base, mine, theirs);
    expect(places(parts)).toHaveLength(2);
    expect(chosenText(parts, new Map())).toBe('# Page\n\n## One\n\nFirst, mine.\n\n## Two\n\nSecond, theirs.\n');
  });

  it('give either text whole when every place is chosen on one side', () => {
    const mine = '# Page\n\nIntro.\n\n## One\n\nFirst, mine.\n\n## Three\n\nThird.\n';
    const theirs = '# Page\n\n## One\n\nFirst, theirs.\n\n## Two\n\nSecond.\n\n- a\n- b\n';
    const parts = compareTexts(base, mine, theirs);
    const all = (side: 'mine' | 'theirs') => new Map(parts.map((_, index) => [index, side] as const));
    expect(chosenText(parts, all('mine')).trim()).toBe(mine.trim());
    expect(chosenText(parts, all('theirs')).trim()).toBe(theirs.trim());
  });

  it('say which section a place is in, and nothing when the texts agree', () => {
    const parts = compareTexts(base, base.replace('Second.', 'Changed.'), base);
    expect(places(parts)[0]).toMatchObject({ heading: 'Two', mine: expect.stringContaining('Changed.') });
    expect(places(compareTexts(base, base, base))).toEqual([]);
  });

  it('keeps a paragraph somebody put in right after one that was rewritten here', () => {
    const mine = base.replace('First.', 'First, mine.');
    const theirs = base.replace('First.\n', 'First.\n\nNew, theirs.\n');
    expect(chosenText(compareTexts(base, mine, theirs), new Map())).toBe(base.replace('First.\n', 'First, mine.\n\nNew, theirs.\n'));
    expect(chosenText(compareTexts(base, theirs, mine), new Map())).toBe(base.replace('First.\n', 'First, mine.\n\nNew, theirs.\n'));
  });

  it('are the same where both made the same change', () => {
    const both = base.replace('First.', 'First, better.');
    expect(places(compareTexts(base, both, both.replace('Second.', 'Second, theirs.')))).toHaveLength(1);
  });

  it('give back either text, whatever was done to them', () => {
    const blocks = ['A.', 'B.', 'C.', 'D.', 'E.', 'F.'];
    let seed = 7;
    const random = (below: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % below;
    const edited = (own: string) =>
      blocks
        .flatMap((block, index) => [[block], [block], [], [`${own}${index}.`], [block, `${own}${index}+.`], [`${own}${index}+.`, block]][random(6)]!)
        .join('\n\n');
    for (let round = 0; round < 300; round += 1) {
      const [mine, theirs] = [edited('m'), edited('t')];
      const parts = compareTexts(blocks.join('\n\n'), mine, theirs);
      for (const [side, text] of [['mine', mine], ['theirs', theirs]] as const) {
        expect(chosenText(parts, new Map(parts.map((_, index) => [index, side] as const))).trim()).toBe(text);
      }
    }
  });

  it('does not glue a block to the one before it', () => {
    const parts = compareTexts('B.\n', 'A.\n', 'B.\n\nC.\n');
    expect(chosenText(parts, new Map(parts.map((_, index) => [index, 'mine'] as const)))).not.toMatch(/A\.\S/);
  });
});
