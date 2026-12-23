import { describe, expect, it } from 'vitest';

import { draftNotes } from '@/lib/development/notes';

const H = { added: 'Added', fixed: 'Fixed', changed: 'Changed' };
const stream = (title: string, ref: string | null, goal = '', issueKeys: string[] = []) => ({ title, ref, goal, issueKeys });

describe('a draft of release notes', () => {
  it('sorts streams by branch, and names them by title, goal or branch, in that order', () => {
    const draft = draftNotes(
      '',
      [
        stream('Sign in with a passkey', 'feature/APP-1-passkey', '', ['APP-1']),
        stream('fix/APP-2-export_dates', 'fix/APP-2-export_dates', '', ['APP-2']),
        stream('chore/x', 'chore/x', '## Goal\n\nFaster *builds*'),
      ],
      H,
    );
    expect(draft).toEqual({
      missing: 3,
      text: '### Added\n\n- Sign in with a passkey (APP-1)\n\n### Fixed\n\n- Export dates (APP-2)\n\n### Changed\n\n- Faster \\*builds\\*',
    });
  });

  it('adds only what the notes do not mention, and never touches what a person wrote', () => {
    const notes = 'Passkeys work now, see APP-1.';
    const streams = [stream('Passkey', 'feature/a', '', ['APP-1']), stream('Dates [beta]', 'fix/b', '', ['APP-12'])];
    const draft = draftNotes(notes, streams, H);
    expect(draft).toEqual({ missing: 1, text: `${notes}\n\n### Fixed\n\n- Dates \\[beta\\] (APP-12)` });
    expect(draftNotes(draft.text, streams, H)).toEqual({ missing: 0, text: draft.text });
    // APP-1 is not mentioned by APP-12.
    expect(draftNotes('About APP-12', streams, H).missing).toBe(1);
  });
});
