import type { StreamRecord } from './service';

/**
 * A first version of release notes, out of what the streams already say.
 *
 * It is a starting point for whoever writes them, so it only ever adds: a
 * stream whose text or issue is mentioned in the notes is left alone, however
 * much a person has reworded it.
 */

export interface NotesHeadings {
  added: string;
  fixed: string;
  changed: string;
}

export interface NotesDraft {
  text: string;
  /** How many streams the notes did not mention. */
  missing: number;
}

type NotesStream = Pick<StreamRecord, 'title' | 'ref' | 'goal'> & { issueKeys: readonly string[] };

const ISSUE = /\b[A-Z][A-Z0-9_]{0,19}-\d{1,9}\b[-_ ]*/g;

export function draftNotes(current: string, streams: readonly NotesStream[], headings: NotesHeadings): NotesDraft {
  const groups: Record<keyof NotesHeadings, string[]> = { added: [], fixed: [], changed: [] };
  let missing = 0;
  for (const stream of streams) {
    const text = escapeMarkdown(describe(stream));
    if (current.includes(text) || stream.issueKeys.some((key) => mentions(current, key))) continue;
    missing += 1;
    groups[groupOf(stream.ref)].push(`- ${text}${stream.issueKeys.length > 0 ? ` (${stream.issueKeys.join(', ')})` : ''}`);
  }
  if (missing === 0) return { text: current, missing };
  const sections = (['added', 'fixed', 'changed'] as const)
    .filter((group) => groups[group].length > 0)
    .map((group) => `### ${headings[group]}\n\n${groups[group].join('\n')}`);
  return { text: [current.trim(), ...sections].filter((part) => part !== '').join('\n\n'), missing };
}

function mentions(text: string, key: string): boolean {
  return new RegExp(`(^|[^A-Z0-9-])${key}(?!\\d)`).test(text);
}

function groupOf(ref: string | null): keyof NotesHeadings {
  const prefix = (ref ?? '').split('/')[0]?.toLowerCase() ?? '';
  if (/^(fix|bugfix|hotfix|bug)$/.test(prefix)) return 'fixed';
  if (/^(feat|feature)$/.test(prefix)) return 'added';
  return 'changed';
}

/** The title a person gave it; for a stream still named after its branch, its goal, then the branch in words. */
function describe(stream: NotesStream): string {
  if (stream.title !== stream.ref) return stream.title;
  const goal = stream.goal
    .split('\n')
    .filter((line) => !/^\s*#/.test(line))
    .map((line) => line.replace(/^[>*\s-]+/, '').trim())
    .find((line) => line !== '');
  if (goal) return goal.length > 160 ? `${goal.slice(0, 159)}…` : goal;
  const words = stream.title.split('/').slice(1).join(' ').replace(ISSUE, '').replace(/[-_]+/g, ' ').trim();
  return words === '' ? stream.title : words.charAt(0).toUpperCase() + words.slice(1);
}

function escapeMarkdown(text: string): string {
  return text.replace(/[\\`*_[\]<>]/g, '\\$&');
}
