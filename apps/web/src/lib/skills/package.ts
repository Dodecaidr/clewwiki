import 'server-only';

import { createHash } from 'node:crypto';
import { MAX_SKILL_BODY_BYTES, parseSkillFrontMatter, SKILL_FRONT_MATTER_KEYS } from '@clewwiki/content/skill';

import { detectImageType } from '../images/detect';
import { PageServiceError } from '../pages/errors';
import { generateSegment } from '../pages/slug';
import { inspectSkill } from './inspect';
import type { SkillFinding } from './inspect';
import { unzip, UnzipError } from './unzip';
import type { UnzipFailure } from './unzip';
import { normalizeSkillInput } from './validate';

/**
 * A skill uploaded as an archive: `SKILL.md` and whatever lies beside it.
 *
 * An archive holds one skill, at its top or in one folder. The files may be
 * text or pictures; a compiled program, an archive inside the archive and
 * anything else that cannot be read by the person who reviews it is refused.
 */

export const MAX_PACKAGE_BYTES = 5 * 1024 * 1024;
const LIMITS = { entries: 100, entryBytes: 1024 * 1024, totalBytes: 5 * 1024 * 1024 };

export interface SkillFile {
  path: string;
  data: Uint8Array;
}

export interface SkillPackage {
  /** Of the archive. What a person accepted is this archive and no other. */
  sha256: string;
  slug: string;
  name: string;
  description: string;
  version: string | null;
  tags: string[];
  body: string;
  files: SkillFile[];
  findings: SkillFinding[];
  /** Front matter fields of the file that are not kept here. */
  dropped: string[];
}

const REFUSALS: Record<UnzipFailure, string> = {
  not_zip: 'This is not a ZIP archive',
  unsupported: 'The archive uses a ZIP feature that is not supported; pack it again with ordinary compression',
  encrypted: 'The archive is protected with a password',
  unsafe_path: 'The archive has a file name that would land outside its folder or clash with another',
  link: 'The archive has a symbolic link; put the file itself in',
  too_many: `A skill has at most ${LIMITS.entries} files`,
  too_large: 'A skill has at most 1 MB per file and 5 MB in all',
  damaged: 'The archive is damaged',
};

function refuse(message: string, details?: Record<string, unknown>): never {
  throw new PageServiceError('validation', message, details);
}

/** The text of a file, or null when it is not text. */
export function textOf(data: Uint8Array): string | null {
  if (data.includes(0)) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data);
  } catch {
    return null;
  }
}

export function readSkillPackage(bytes: Uint8Array, options: { slug?: string } = {}): SkillPackage {
  let entries;
  try {
    entries = unzip(bytes, LIMITS);
  } catch (error) {
    if (!(error instanceof UnzipError)) throw error;
    refuse(REFUSALS[error.reason], { reason: error.reason, ...(error.entry === null ? {} : { file: error.entry }) });
  }

  const manifests = entries.filter((entry) => /(^|\/)SKILL\.md$/i.test(entry.path));
  const [manifest] = [...manifests].sort((a, b) => a.path.split('/').length - b.path.split('/').length);
  if (!manifest) refuse('The archive has no SKILL.md', { reason: 'no_skill_md' });
  const root = manifest.path.slice(0, manifest.path.length - 'SKILL.md'.length);
  const outside = entries.find((entry) => !entry.path.startsWith(root));
  if (outside) {
    refuse('An archive holds one skill: SKILL.md at the top or in one folder, and everything else beside it', {
      reason: 'several_skills',
      file: outside.path,
    });
  }

  const source = textOf(manifest.data);
  if (source === null) refuse('SKILL.md is not UTF-8 text', { reason: 'binary', file: 'SKILL.md' });
  if (manifest.data.length > MAX_SKILL_BODY_BYTES + 8192) refuse(`SKILL.md is at most ${MAX_SKILL_BODY_BYTES} bytes`, { reason: 'body_too_large' });
  const { text, dropped } = simplifyFrontMatter(source);
  if (!parseSkillFrontMatter(text).found) {
    refuse('SKILL.md has to begin with a name and a description between two --- lines', { reason: 'no_front_matter' });
  }
  const fields = normalizeSkillInput({ body: text }, { partial: false });

  const files: SkillFile[] = [];
  const readable = [{ path: 'SKILL.md', text: source }];
  for (const entry of entries) {
    if (entry === manifest) continue;
    const path = entry.path.slice(root.length);
    if (path === '.clewwiki-skill.json') continue;
    const content = textOf(entry.data);
    if (content !== null) readable.push({ path, text: content });
    else if (detectImageType(entry.data) === null) {
      refuse('A skill holds text files and pictures only, so that whoever reviews it can read all of it', {
        reason: 'binary',
        file: path,
      });
    }
    files.push({ path, data: entry.data });
  }
  files.sort((a, b) => a.path.localeCompare(b.path));

  const folder = root.split('/').at(-2) ?? '';
  return {
    sha256: createHash('sha256').update(bytes).digest('hex'),
    slug: options.slug ?? generateSegment(folder === '' ? (fields.name as string) : folder),
    name: fields.name as string,
    description: fields.description as string,
    version: fields.version ?? null,
    tags: fields.tags ?? [],
    body: fields.body ?? '',
    files,
    findings: inspectSkill(readable),
    dropped,
  };
}

/**
 * Front matter as skills in the wild write it, brought down to what is stored
 * here: a value folded over several lines becomes one, and fields this
 * instance has no column for are taken out and reported.
 */
export function simplifyFrontMatter(source: string): { text: string; dropped: string[] } {
  const lines = source.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').split('\n');
  const close = lines[0]?.trim() === '---' ? lines.findIndex((line, index) => index > 0 && line.trim() === '---') : -1;
  if (close < 0) return { text: source, dropped: [] };

  const kept: string[] = [];
  const dropped: string[] = [];
  for (let index = 1; index < close; index += 1) {
    const match = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(lines[index] ?? '');
    if (!match) {
      kept.push(lines[index] ?? '');
      continue;
    }
    const key = match[1] as string;
    const under: string[] = [];
    while (index + 1 < close && /^(\s+\S|\s*$|-\s)/.test(lines[index + 1] ?? '')) under.push((lines[(index += 1)] ?? '').trim());
    const more = under.filter((line) => line !== '');
    if (!(SKILL_FRONT_MATTER_KEYS as readonly string[]).includes(key)) {
      dropped.push(key);
      continue;
    }
    const first = /^[>|][+-]?\d?$/.test(match[2] ?? '') ? '' : (match[2] ?? '').trim();
    const value =
      key === 'tags' && more.length > 0
        ? `[${more.map((line) => line.replace(/^-\s*/, '')).join(', ')}]`
        : [first, ...more].filter((part) => part !== '').join(' ');
    kept.push(`${key}: ${value}`);
  }
  return { text: ['---', ...kept, ...lines.slice(close)].join('\n'), dropped };
}
