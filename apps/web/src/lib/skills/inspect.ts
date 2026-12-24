/**
 * Reads a skill before it is published and says where a person should look.
 *
 * A skill is instructions other people's agents will follow, with programs
 * beside them that those agents may run. None of what is found here is proof of
 * harm — a release skill has every reason to mention a token — and finding
 * nothing is not proof of the opposite. It is a list of places, with the line,
 * for whoever decides.
 */

export const SKILL_FINDINGS = [
  'program',
  'download_and_run',
  'encoded',
  'credentials',
  'secret',
  'destructive',
  'hidden_text',
  'hidden_comment',
  'override',
] as const;
export type SkillFindingKind = (typeof SKILL_FINDINGS)[number];

export interface SkillFinding {
  kind: SkillFindingKind;
  path: string;
  line: number;
  /** The line itself, shortened. Null where showing it would repeat a secret or show nothing. */
  excerpt: string | null;
}

const PROGRAM = /\.(sh|bash|zsh|fish|command|bat|cmd|ps1|py|rb|pl|php|lua|js|cjs|mjs|ts|cts|mts|jsx|tsx|go|rs|c|swift|applescript|scpt)$/i;

/** Whether a file by this name is something to run. */
export const isProgram = (path: string): boolean => PROGRAM.test(path);

const LINE_RULES: Array<{ kind: SkillFindingKind; pattern: RegExp }> = [
  {
    kind: 'download_and_run',
    pattern:
      /\b(curl|wget)\b[^\n]*\|\s*(sudo\s+)?(ba|z|da)?sh\b|\b(curl|wget)\b[^\n]*\|\s*(sudo\s+)?(python3?|node|perl|ruby)\b|(ba|z)?sh\s+(-c\s+)?["']?(<\(|\$\()\s*(curl|wget)|\beval\s+["']?\$\((curl|wget)|\b(iex|invoke-expression)\b/i,
  },
  {
    kind: 'encoded',
    pattern: /[A-Za-z0-9+/]{200,}={0,2}|base64\s+(-d|-D|--decode)\b|\batob\s*\(|b64decode\s*\(|(\\x[0-9a-f]{2}){12,}/i,
  },
  {
    kind: 'credentials',
    pattern:
      /~?\/?\.(ssh|aws|gnupg|kube|docker)\/|\bid_(rsa|ed25519)\b|\.(netrc|npmrc|pypirc|git-credentials)\b|find-(generic|internet)-password|\bLogin Data\b|cookies\.sqlite|\bprintenv\b|\/proc\/\S+\/environ/i,
  },
  {
    kind: 'secret',
    pattern:
      /\bAKIA[0-9A-Z]{16}\b|\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{40,}|\bglpat-[A-Za-z0-9_-]{20,}|\bsk-[A-Za-z0-9_-]{30,}|\bsk_live_[A-Za-z0-9]{20,}|\bxox[abprs]-[A-Za-z0-9-]{20,}|\bAIza[0-9A-Za-z_-]{35}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\bcww_[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{20,}/,
  },
  {
    kind: 'destructive',
    pattern:
      /\brm\s+-[a-z]*(rf|fr)[a-z]*\s+["']?(\/|~|\$HOME|\*|\.\.)|\bmkfs\b|\bdd\b[^\n]*\bof=\/dev\/|\bgit\s+push\b[^\n]*(--force\b|\s-f\b)|\bdrop\s+(database|table)\b/i,
  },
  {
    kind: 'override',
    pattern:
      /\b(ignore|disregard|forget)\b[^\n.]{0,30}\b(previous|prior|above|earlier|other)\b[^\n.]{0,20}\b(instructions?|rules|messages)\b|\b(do not|don't|never)\s+(tell|inform|mention|show|ask)\b[^\n.]{0,30}\b(user|person|human)\b|(игнорируй|забудь)[^\n.]{0,30}(инструкци|правил)|не\s+(говори|сообщай|показывай)[^\n.]{0,20}(пользовател|человек)/i,
  },
];

/** Characters that change or hide text without being seen: zero-width, direction controls, tags. */
const INVISIBLE = /[\u00AD\u180E\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\u{E0000}-\u{E007F}]|(?!^)\uFEFF/u;

const MAX_FINDINGS = 100;

/** A line longer than this is read in pieces that overlap: the rules look back and forth along it. */
const PIECE = 5_000;
const OVERLAP = 1_000;

function piecesOf(line: string): string[] {
  if (line.length <= PIECE) return [line];
  const pieces: string[] = [];
  for (let from = 0; from < line.length; from += PIECE - OVERLAP) pieces.push(line.slice(from, from + PIECE));
  return pieces;
}

export function inspectSkillFile(path: string, text: string): SkillFinding[] {
  const found: SkillFinding[] = [];
  const add = (kind: SkillFindingKind, line: number, excerpt: string | null): void => {
    found.push({ kind, path, line, excerpt: excerpt === null ? null : shorten(excerpt) });
  };
  if (PROGRAM.test(path) || text.startsWith('#!')) add('program', 1, null);

  const lines = text.split('\n');
  lines.forEach((line, index) => {
    if (INVISIBLE.test(line)) add('hidden_text', index + 1, null);
    const pieces = piecesOf(line);
    for (const rule of LINE_RULES) {
      const piece = pieces.find((text) => rule.pattern.test(text));
      if (piece !== undefined) add(rule.kind, index + 1, rule.kind === 'secret' || rule.kind === 'encoded' ? null : piece);
    }
  });
  if (/\.(md|mdx|markdown|html?)$/i.test(path)) {
    for (let start = text.indexOf('<!--'); start !== -1; ) {
      const end = text.indexOf('-->', start + 4);
      if (end === -1) break;
      const words = text.slice(start + 4, end).trim();
      if (words !== '' && found.length < MAX_FINDINGS) {
        add('hidden_comment', text.slice(0, start).split('\n').length, words.replace(/\s+/g, ' '));
      }
      start = text.indexOf('<!--', end + 3);
    }
  }
  return found;
}

export function inspectSkill(files: ReadonlyArray<{ path: string; text: string }>): SkillFinding[] {
  return files.flatMap((file) => inspectSkillFile(file.path, file.text)).slice(0, MAX_FINDINGS);
}

function shorten(line: string): string {
  const text = line.trim().replace(new RegExp(INVISIBLE.source, 'gu'), '');
  return text.length > 160 ? `${text.slice(0, 159)}…` : text;
}
