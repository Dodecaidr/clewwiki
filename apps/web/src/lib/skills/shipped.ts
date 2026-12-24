import 'server-only';

import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

import { parseSkillFrontMatter } from '@clewwiki/content/skill';

import type { SkillFile } from './package';
import { createSkill, getSkillBySlug, listSkillFiles, updateSkill } from './service';
import type { SkillActor } from './service';
import { normalizeSkillInput } from './validate';

/**
 * The skills that come with clewwiki: how to write tasks, pages, reports and
 * slides people can read. They are ordinary skill folders in `apps/web/skills`,
 * and nothing puts them into a space until somebody asks for it. From then on
 * they are the space's own and may be edited like any other.
 */

export interface ShippedSkill {
  slug: string;
  name: string;
  description: string;
  version: string | null;
  tags: string[];
  body: string;
  files: SkillFile[];
}

/** `new`: not in the space. `same`: as it ships. `different`: edited there, or from another release. */
export type ShippedState = 'new' | 'same' | 'different';

const skillsDir = (): string => path.join(process.cwd(), 'skills');

export async function readShippedSkills(dir: string = skillsDir()): Promise<ShippedSkill[]> {
  const folders = (await readdir(dir, { withFileTypes: true })).filter((entry) => entry.isDirectory());
  const skills = await Promise.all(folders.map((folder) => readShippedSkill(path.join(dir, folder.name), folder.name)));
  return skills.sort((a, b) => a.slug.localeCompare(b.slug));
}

async function readShippedSkill(dir: string, slug: string): Promise<ShippedSkill> {
  const source = await readFile(path.join(dir, 'SKILL.md'), 'utf8');
  if (!parseSkillFrontMatter(source).found) throw new Error(`${slug}/SKILL.md has no front matter`);
  const fields = normalizeSkillInput({ body: source }, { partial: false });
  const files: SkillFile[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile() || entry.name.startsWith('.') || entry.name.endsWith('.pyc')) continue;
    const full = path.join(entry.parentPath, entry.name);
    const name = path.relative(dir, full).split(path.sep).join('/');
    if (name !== 'SKILL.md') files.push({ path: name, data: new Uint8Array(await readFile(full)) });
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  return {
    slug,
    name: fields.name as string,
    description: fields.description as string,
    version: fields.version ?? null,
    tags: fields.tags ?? [],
    body: fields.body ?? '',
    files,
  };
}

async function stateOf(workspaceId: string, spaceId: string, shipped: ShippedSkill): Promise<ShippedState> {
  const stored = await getSkillBySlug(workspaceId, spaceId, shipped.slug);
  if (!stored) return 'new';
  const digest = (files: ReadonlyArray<{ path: string; sha256: string }>): string =>
    files.map((file) => `${file.sha256} ${file.path}`).sort().join('\n');
  const same =
    stored.name === shipped.name &&
    stored.description === shipped.description &&
    stored.version === shipped.version &&
    stored.tags.join('\0') === shipped.tags.join('\0') &&
    stored.body === shipped.body &&
    digest(await listSkillFiles(stored.id)) ===
      digest(shipped.files.map((file) => ({ path: file.path, sha256: createHash('sha256').update(file.data).digest('hex') })));
  return same ? 'same' : 'different';
}

export async function shippedSkillsFor(
  workspaceId: string,
  spaceId: string,
): Promise<Array<ShippedSkill & { state: ShippedState }>> {
  const skills = await readShippedSkills();
  return Promise.all(skills.map(async (skill) => ({ ...skill, state: await stateOf(workspaceId, spaceId, skill) })));
}

/**
 * Puts the shipped skills into a space. One that is there but differs is left
 * alone unless `replace` says otherwise: the difference may be the team's work.
 * What is replaced stays in the skill's history.
 */
export async function addShippedSkills(input: {
  workspaceId: string;
  spaceId: string;
  spaceKey: string;
  actor: SkillActor;
  replace?: boolean;
}): Promise<{ added: string[]; replaced: string[]; kept: string[] }> {
  const result = { added: [] as string[], replaced: [] as string[], kept: [] as string[] };
  const { workspaceId, spaceId, spaceKey, actor } = input;
  for (const { state, ...skill } of await shippedSkillsFor(workspaceId, spaceId)) {
    if (state === 'new') {
      await createSkill({ workspaceId, spaceId, spaceKey, actor, ...skill });
      result.added.push(skill.slug);
    } else if (state === 'different' && input.replace) {
      await updateSkill({ workspaceId, spaceId, spaceKey, actor, ...skill });
      result.replaced.push(skill.slug);
    } else if (state === 'different') {
      result.kept.push(skill.slug);
    }
  }
  return result;
}
