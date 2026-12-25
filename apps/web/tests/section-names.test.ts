import { describe, expect, it } from 'vitest';

import { locateSections, renamedSections, replaceSection } from '@/lib/pages/section-edit';

describe('what a write leaves of the names of sections', () => {
  const after = (body: string, id: string, text: string) => {
    const section = locateSections(body).find((entry) => entry.id === id)!;
    const written = replaceSection(body, id, section.hash, text);
    const { renamed, gone } = renamedSections(body, written.body, written.from, text === '');
    return { renamed: [...renamed], gone };
  };

  it('does not take the next section for the one that was removed', () => {
    expect(after('# Page\n\n## One\n\n## Two\n', 'one', '')).toEqual({ renamed: [], gone: ['one'] });
    expect(after('## Setup\n\nA.\n\n## Setup\n\nB.\n', 'setup', '')).toEqual({ renamed: [['setup-2', 'setup']], gone: ['setup'] });
    expect(after('## One\n\n### Part\n\n## Two\n', 'one', '')).toEqual({ renamed: [], gone: ['one', 'part'] });
  });

  it('names what was inside a rewritten section and is not any more', () => {
    expect(after('## One\n\n### Part\n\n### Rest\n\n## Two\n', 'one', '## First\n\n### Rest')).toEqual({
      renamed: [['one', 'first']],
      gone: ['part'],
    });
  });
});
