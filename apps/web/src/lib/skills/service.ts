import 'server-only';

import { createHash } from 'node:crypto';

import { and, asc, desc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import { skillBlobs, skillFiles, skillRevisions, skills, spaces } from '@clewwiki/db';
import type { ActorKind, SkillRevisionRow } from '@clewwiki/db';

import { recordAudit } from '../audit';
import { getDatabase } from '../db';
import type { DbExecutor } from '../db';
import { PageServiceError } from '../pages/errors';
import { generateSegment, withNumericSuffix } from '../pages/slug';
import { inspectSkillFile, isProgram } from './inspect';
import type { SkillFile } from './package';
import { skillMarkdown } from './serialize';
import { assertSkillSlug, normalizeSkillInput } from './validate';

/**
 * The skills service.
 *
 * A skill belongs to one space of one workspace, and every function here takes
 * both and puts them in the SQL predicate, so a skill in another space is
 * invisible rather than forbidden — the rule pages follow. Writes are audited
 * in the transaction that performs them (`skill.created`, `skill.updated`,
 * `skill.deleted`), so the log and the table cannot disagree.
 *
 * Deletion is soft, like a page's: the row stays, `deleted_at` is set, and the
 * partial unique index on `(space_id, slug)` covers live rows only, which is
 * what lets a slug be used again afterwards.
 *
 * Every write leaves a revision holding the whole skill, its files included, so
 * what somebody overwrote can be read and put back.
 */

export interface SkillActor {
  type: ActorKind;
  id: string;
}

export interface SkillRecord {
  id: string;
  workspaceId: string;
  spaceId: string;
  slug: string;
  name: string;
  description: string;
  body: string;
  version: string | null;
  tags: string[];
  createdByType: ActorKind;
  createdById: string;
  updatedByType: ActorKind;
  updatedById: string;
  createdAt: Date;
  updatedAt: Date;
}

const skillColumns = {
  id: skills.id,
  workspaceId: skills.workspaceId,
  spaceId: skills.spaceId,
  slug: skills.slug,
  name: skills.name,
  description: skills.description,
  body: skills.body,
  version: skills.version,
  tags: skills.tags,
  createdByType: skills.createdByType,
  createdById: skills.createdById,
  updatedByType: skills.updatedByType,
  updatedById: skills.updatedById,
  createdAt: skills.createdAt,
  updatedAt: skills.updatedAt,
} as const;

const UNIQUE_VIOLATION = '23505';

function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current !== null && current !== undefined; depth += 1) {
    if (
      typeof current === 'object' &&
      'code' in current &&
      (current as { code?: unknown }).code === UNIQUE_VIOLATION
    ) {
      return true;
    }
    current = typeof current === 'object' ? (current as { cause?: unknown }).cause : undefined;
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* Reads                                                               */
/* ------------------------------------------------------------------ */

export interface ListSkillsOptions {
  /** Only skills carrying this tag. */
  tag?: string;
  limit?: number;
}

/** How many skills one listing ever returns. */
export const MAX_SKILLS_PER_LISTING = 500;

export async function listSkills(
  workspaceId: string,
  spaceId: string,
  options: ListSkillsOptions = {},
): Promise<SkillRecord[]> {
  const db = getDatabase();
  const filters = [
    eq(skills.workspaceId, workspaceId),
    eq(skills.spaceId, spaceId),
    isNull(skills.deletedAt),
  ];
  if (options.tag !== undefined && options.tag.trim() !== '') {
    const tag = options.tag.trim().toLowerCase();
    filters.push(sql`${skills.tags} @> ARRAY[${tag}]::text[]`);
  }

  return db
    .select(skillColumns)
    .from(skills)
    .where(and(...filters))
    .orderBy(asc(skills.name), asc(skills.slug))
    .limit(Math.min(Math.max(options.limit ?? MAX_SKILLS_PER_LISTING, 1), MAX_SKILLS_PER_LISTING));
}

export async function getSkillBySlug(
  workspaceId: string,
  spaceId: string,
  slug: string,
): Promise<SkillRecord | null> {
  const value = slug.trim().toLowerCase();
  const db = getDatabase();
  const [row] = await db
    .select(skillColumns)
    .from(skills)
    .where(
      and(
        eq(skills.workspaceId, workspaceId),
        eq(skills.spaceId, spaceId),
        eq(skills.slug, value),
        isNull(skills.deletedAt),
      ),
    )
    .limit(1);
  return row ?? null;
}

export interface SkillFileInfo {
  path: string;
  size: number;
  sha256: string;
}

/** What lies beside a skill's `SKILL.md`, without the bytes. */
export async function listSkillFiles(skillId: string, executor: DbExecutor = getDatabase()): Promise<SkillFileInfo[]> {
  return executor
    .select({ path: skillFiles.path, size: skillFiles.size, sha256: skillFiles.sha256 })
    .from(skillFiles)
    .where(eq(skillFiles.skillId, skillId))
    .orderBy(asc(skillFiles.path));
}

/** Which of these skills come with a program. */
export async function listSkillsWithPrograms(skillIds: readonly string[]): Promise<Set<string>> {
  if (skillIds.length === 0) return new Set();
  const rows = await getDatabase()
    .select({ skillId: skillFiles.skillId, path: skillFiles.path })
    .from(skillFiles)
    .where(inArray(skillFiles.skillId, [...skillIds]));
  return new Set(rows.filter((row) => isProgram(row.path)).map((row) => row.skillId));
}

export async function readSkillFiles(skillId: string): Promise<SkillFile[]> {
  return getDatabase()
    .select({ path: skillFiles.path, data: skillFiles.data })
    .from(skillFiles)
    .where(eq(skillFiles.skillId, skillId))
    .orderBy(asc(skillFiles.path));
}

export async function readSkillFile(skillId: string, path: string): Promise<SkillFile | null> {
  const [row] = await getDatabase()
    .select({ path: skillFiles.path, data: skillFiles.data })
    .from(skillFiles)
    .where(and(eq(skillFiles.skillId, skillId), eq(skillFiles.path, path)))
    .limit(1);
  return row ?? null;
}

/** Puts these files in place of the stored ones. False when they are the same already. */
async function replaceFiles(tx: DbExecutor, skillId: string, files: readonly SkillFile[]): Promise<boolean> {
  const rows = files.map((file) => ({
    skillId,
    path: file.path,
    data: file.data,
    size: file.data.length,
    sha256: createHash('sha256').update(file.data).digest('hex'),
  }));
  const signature = (list: ReadonlyArray<{ path: string; sha256: string }>): string =>
    list
      .map((entry) => `${entry.sha256} ${entry.path}`)
      .sort()
      .join('\n');
  if (signature(rows) === signature(await listSkillFiles(skillId, tx))) return false;
  await tx.delete(skillFiles).where(eq(skillFiles.skillId, skillId));
  if (rows.length > 0) await tx.insert(skillFiles).values(rows);
  return true;
}

/** Remembers the skill as it now is. Called last in the transaction that wrote it. */
async function recordRevision(
  tx: DbExecutor,
  skill: SkillRecord,
  actor: SkillActor,
  restoredFrom: number | null = null,
): Promise<void> {
  await tx.execute(sql`
    insert into ${skillBlobs} (skill_id, sha256, data)
    select distinct on (sha256) skill_id, sha256, data from ${skillFiles} where skill_id = ${skill.id}
    on conflict do nothing`);
  // The skill's row is locked by the caller, so two writers cannot take one number.
  const [last] = await tx
    .select({ number: sql<number>`coalesce(max(${skillRevisions.number}), 0)::int` })
    .from(skillRevisions)
    .where(eq(skillRevisions.skillId, skill.id));
  await tx.insert(skillRevisions).values({
    skillId: skill.id,
    number: (last?.number ?? 0) + 1,
    slug: skill.slug,
    name: skill.name,
    description: skill.description,
    body: skill.body,
    version: skill.version,
    tags: skill.tags,
    files: await listSkillFiles(skill.id, tx),
    restoredFrom,
    authorType: actor.type,
    authorId: actor.id,
  });
}

/** What a skill has been, newest first. The caller has already found the skill in its space. */
export async function listSkillRevisions(skillId: string, limit = 100): Promise<SkillRevisionRow[]> {
  return getDatabase()
    .select()
    .from(skillRevisions)
    .where(eq(skillRevisions.skillId, skillId))
    .orderBy(desc(skillRevisions.number))
    .limit(Math.min(Math.max(limit, 1), 500));
}

export interface ChangedSkill {
  slug: string;
  name: string;
  space: { key: string; name: string };
  /** Versions in the period, and the latest of them. */
  versions: number;
  number: number;
  at: Date;
  by: { type: 'user' | 'agent'; id: string };
}

/** Skills somebody wrote in the last `days`, one row each, the latest first. With `authorType`, only what they wrote. */
export async function listChangedSkills(input: {
  workspaceId: string;
  spaceIds: readonly string[];
  days: number;
  authorType?: 'user' | 'agent' | undefined;
  /** Leaves out a skill a person has written since the agent did: somebody has had it open. */
  untouchedByPeople?: boolean;
  limit?: number;
}): Promise<ChangedSkill[]> {
  if (input.spaceIds.length === 0) return [];
  const since = new Date(Date.now() - input.days * 86_400_000);
  const rows = await getDatabase()
    .select({
      skillId: skills.id,
      slug: skills.slug,
      name: skills.name,
      key: spaces.key,
      spaceName: spaces.name,
      number: skillRevisions.number,
      at: skillRevisions.createdAt,
      type: skillRevisions.authorType,
      id: skillRevisions.authorId,
      versions: sql<number>`count(*) over (partition by ${skills.id})`.mapWith(Number),
      nth: sql<number>`row_number() over (partition by ${skills.id} order by ${skillRevisions.number} desc)`.mapWith(Number).as('nth'),
    })
    .from(skillRevisions)
    .innerJoin(skills, eq(skills.id, skillRevisions.skillId))
    .innerJoin(spaces, eq(spaces.id, skills.spaceId))
    .where(
      and(
        eq(skills.workspaceId, input.workspaceId),
        inArray(skills.spaceId, [...input.spaceIds]),
        isNull(skills.deletedAt),
        gt(skillRevisions.createdAt, since),
        input.authorType ? eq(skillRevisions.authorType, input.authorType) : undefined,
        input.untouchedByPeople
          ? sql`not exists (select 1 from skill_revisions later where later.skill_id = ${skills.id} and later.author_type = 'user' and later.number > ${skillRevisions.number})`
          : undefined,
      ),
    )
    .orderBy(sql`nth`, desc(skillRevisions.createdAt))
    .limit(input.limit ?? 50);
  return rows
    .filter((row) => row.nth === 1)
    .map(({ key, spaceName, type, id, slug, name, versions, number, at }) => ({
      slug,
      name,
      space: { key, name: spaceName },
      versions,
      number,
      at,
      by: { type, id },
    }));
}

export async function getSkillRevision(
  skillId: string,
  number: number,
  executor: DbExecutor = getDatabase(),
): Promise<SkillRevisionRow | null> {
  const [row] = await executor
    .select()
    .from(skillRevisions)
    .where(and(eq(skillRevisions.skillId, skillId), eq(skillRevisions.number, number)))
    .limit(1);
  return row ?? null;
}

/** The files of a revision with their bytes. */
export async function readRevisionFiles(revision: SkillRevisionRow): Promise<SkillFile[]> {
  if (revision.files.length === 0) return [];
  const rows = await getDatabase()
    .select({ sha256: skillBlobs.sha256, data: skillBlobs.data })
    .from(skillBlobs)
    .where(
      and(
        eq(skillBlobs.skillId, revision.skillId),
        inArray(skillBlobs.sha256, [...new Set(revision.files.map((file) => file.sha256))]),
      ),
    );
  const bytes = new Map(rows.map((row) => [row.sha256, row.data]));
  return revision.files.map((file) => {
    const data = bytes.get(file.sha256);
    if (!data) throw new Error(`Skill ${revision.skillId}: the bytes of ${file.path} are missing`);
    return { path: file.path, data };
  });
}

/** Every tag in use in a space, most used first — what the filter offers. */
export async function listSkillTags(workspaceId: string, spaceId: string): Promise<string[]> {
  const db = getDatabase();
  const rows = await db
    .select({ tag: sql<string>`tag`, count: sql<number>`count(*)::int` })
    .from(sql`(select unnest(${skills.tags}) as tag from ${skills}
      where ${skills.workspaceId} = ${workspaceId}
        and ${skills.spaceId} = ${spaceId}
        and ${skills.deletedAt} is null) as tags`)
    .groupBy(sql`tag`)
    .orderBy(desc(sql`count(*)`), asc(sql`tag`));
  return rows.map((row) => row.tag);
}

/* ------------------------------------------------------------------ */
/* Writes                                                              */
/* ------------------------------------------------------------------ */

export interface CreateSkillInput {
  workspaceId: string;
  spaceId: string;
  spaceKey: string;
  actor: SkillActor;
  name?: string;
  description?: string;
  version?: string | null;
  tags?: readonly string[];
  body?: string;
  /** What lies beside `SKILL.md`. */
  files?: readonly SkillFile[];
  /** The slug to use. Omit to generate it from the name and number it if taken. */
  slug?: string;
}

/**
 * An agent cannot vouch for instructions other agents will follow. What the
 * check points at has to be read by a person, so an agent's text with any of it
 * is refused here, whichever way it came.
 */
function refuseUnread(actor: SkillActor, text: string): void {
  if (actor.type !== 'agent') return;
  const findings = inspectSkillFile('SKILL.md', text);
  if (findings.length === 0) return;
  throw new PageServiceError(
    'validation',
    'This skill has places a person has to read first. Ask somebody to save it on the Skills page',
    { reason: 'findings', findings },
  );
}

/** How many numbered slugs are tried before a generated one gives up. */
const MAX_GENERATED_SUFFIX = 200;

export async function createSkill(input: CreateSkillInput): Promise<SkillRecord> {
  const normalized = normalizeSkillInput(
    {
      name: input.name,
      description: input.description,
      version: input.version,
      tags: input.tags,
      body: input.body ?? '',
    },
    { partial: false },
  );
  const name = normalized.name as string;
  const description = normalized.description as string;
  refuseUnread(
    input.actor,
    skillMarkdown({ name, description, body: normalized.body ?? '', version: normalized.version ?? null, tags: normalized.tags ?? [] }),
  );

  const explicitSlug = input.slug !== undefined && input.slug.trim() !== '';
  const base = explicitSlug ? assertSkillSlug(input.slug as string) : generateSegment(name);

  const db = getDatabase();

  const insert = async (slug: string): Promise<SkillRecord> =>
    db.transaction(async (tx) => {
      const [created] = await tx
        .insert(skills)
        .values({
          workspaceId: input.workspaceId,
          spaceId: input.spaceId,
          slug,
          name,
          description,
          body: normalized.body ?? '',
          version: normalized.version ?? null,
          tags: normalized.tags ?? [],
          createdByType: input.actor.type,
          createdById: input.actor.id,
          updatedByType: input.actor.type,
          updatedById: input.actor.id,
        })
        .returning(skillColumns);
      if (!created) throw new PageServiceError('conflict', 'The skill could not be created');
      if (input.files) await replaceFiles(tx, created.id, input.files);
      await recordRevision(tx, created, input.actor);

      await recordAudit(
        {
          workspaceId: input.workspaceId,
          actorType: input.actor.type,
          actorId: input.actor.id,
          action: 'skill.created',
          target: created.id,
          metadata: {
            space: input.spaceKey,
            slug: created.slug,
            name: created.name,
            ...(input.files ? { files: input.files.length } : {}),
          },
        },
        tx,
      );
      return created;
    });

  // An explicit slug that is taken is a conflict the caller has to resolve; a
  // generated one is numbered, so creating two skills with the same name works.
  if (explicitSlug) {
    try {
      return await insert(base);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new PageServiceError('conflict', `A skill with the slug ${base} already exists in this space`, {
          slug: base,
          space: input.spaceKey,
        });
      }
      throw error;
    }
  }

  for (let attempt = 1; attempt <= MAX_GENERATED_SUFFIX; attempt += 1) {
    const slug = withNumericSuffix(base, attempt);
    try {
      return await insert(slug);
    } catch (error) {
      if (isUniqueViolation(error)) continue;
      throw error;
    }
  }
  throw new PageServiceError(
    'conflict',
    `Every numbered variant of ${base} is taken here; choose a slug explicitly`,
    { slug: base },
  );
}

export interface UpdateSkillInput {
  workspaceId: string;
  spaceId: string;
  spaceKey: string;
  slug: string;
  actor: SkillActor;
  name?: string;
  description?: string;
  version?: string | null;
  tags?: readonly string[];
  body?: string;
  /** Replaces everything beside `SKILL.md`; left out, the files stay as they are. */
  files?: readonly SkillFile[];
  /** A new slug. The old one becomes free at once, like a moved page's path. */
  newSlug?: string;
  /** The revision this write puts back. */
  restoredFrom?: number;
}

export async function updateSkill(input: UpdateSkillInput): Promise<SkillRecord> {
  const normalized = normalizeSkillInput(
    {
      name: input.name,
      description: input.description,
      version: input.version,
      tags: input.tags,
      body: input.body,
    },
    { partial: true },
  );
  const newSlug = input.newSlug !== undefined ? assertSkillSlug(input.newSlug) : undefined;

  const db = getDatabase();
  try {
    return await db.transaction(async (tx) => {
      const [current] = await tx
        .select(skillColumns)
        .from(skills)
        .where(
          and(
            eq(skills.workspaceId, input.workspaceId),
            eq(skills.spaceId, input.spaceId),
            eq(skills.slug, input.slug.trim().toLowerCase()),
            isNull(skills.deletedAt),
          ),
        )
        .limit(1)
        .for('update');
      if (!current) throw new PageServiceError('not_found', 'Skill not found');

      const changes: Partial<typeof skills.$inferInsert> = {};
      const changed: string[] = [];
      if (normalized.name !== undefined && normalized.name !== current.name) {
        changes.name = normalized.name;
        changed.push('name');
      }
      if (normalized.description !== undefined && normalized.description !== current.description) {
        changes.description = normalized.description;
        changed.push('description');
      }
      if (normalized.version !== undefined && normalized.version !== current.version) {
        changes.version = normalized.version;
        changed.push('version');
      }
      if (
        normalized.tags !== undefined &&
        normalized.tags.join('\0') !== current.tags.join('\0')
      ) {
        changes.tags = normalized.tags;
        changed.push('tags');
      }
      if (normalized.body !== undefined && normalized.body !== current.body) {
        changes.body = normalized.body;
        changed.push('body');
      }
      if (newSlug !== undefined && newSlug !== current.slug) {
        changes.slug = newSlug;
        changed.push('slug');
      }

      // The whole text again, not only what is new in it: a line a person let
      // through can be made to mean something else by the words around it. A
      // new number or tag on such a skill changes nothing in it.
      const next = { ...current, ...changes } as SkillRecord;
      refuseUnread(
        input.actor,
        changed.some((field) => field === 'name' || field === 'description' || field === 'body')
          ? skillMarkdown(next)
          : [next.version ?? '', ...next.tags].join('\n'),
      );

      if (input.files && (await replaceFiles(tx, current.id, input.files))) changed.push('files');

      if (changed.length === 0) return current;

      const [updated] = await tx
        .update(skills)
        .set({
          ...changes,
          updatedByType: input.actor.type,
          updatedById: input.actor.id,
          updatedAt: new Date(),
        })
        .where(eq(skills.id, current.id))
        .returning(skillColumns);
      if (!updated) throw new PageServiceError('not_found', 'Skill not found');
      await recordRevision(tx, updated, input.actor, input.restoredFrom ?? null);

      await recordAudit(
        {
          workspaceId: input.workspaceId,
          actorType: input.actor.type,
          actorId: input.actor.id,
          action: 'skill.updated',
          target: updated.id,
          metadata: {
            space: input.spaceKey,
            slug: updated.slug,
            fields: changed,
            ...(input.restoredFrom === undefined ? {} : { restored_from: input.restoredFrom }),
          },
        },
        tx,
      );
      return updated;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new PageServiceError('conflict', `A skill with the slug ${newSlug} already exists in this space`, {
        slug: newSlug,
        space: input.spaceKey,
      });
    }
    throw error;
  }
}

/**
 * Puts a skill back to an earlier revision, as a new one: nothing in between is
 * lost. The slug stays what it is now, since links and installs use it.
 */
export async function restoreSkillRevision(input: {
  workspaceId: string;
  spaceId: string;
  spaceKey: string;
  slug: string;
  number: number;
  actor: SkillActor;
}): Promise<SkillRecord> {
  const skill = await getSkillBySlug(input.workspaceId, input.spaceId, input.slug);
  const revision = skill ? await getSkillRevision(skill.id, input.number) : null;
  if (!skill || !revision) throw new PageServiceError('not_found', 'Skill revision not found');
  return updateSkill({
    workspaceId: input.workspaceId,
    spaceId: input.spaceId,
    spaceKey: input.spaceKey,
    slug: skill.slug,
    actor: input.actor,
    name: revision.name,
    description: revision.description,
    version: revision.version,
    tags: revision.tags,
    body: revision.body,
    files: await readRevisionFiles(revision),
    restoredFrom: revision.number,
  });
}

export interface DeleteSkillInput {
  workspaceId: string;
  spaceId: string;
  spaceKey: string;
  slug: string;
  actor: SkillActor;
}

export async function deleteSkill(input: DeleteSkillInput): Promise<{ slug: string }> {
  const db = getDatabase();
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select({ id: skills.id, slug: skills.slug, name: skills.name })
      .from(skills)
      .where(
        and(
          eq(skills.workspaceId, input.workspaceId),
          eq(skills.spaceId, input.spaceId),
          eq(skills.slug, input.slug.trim().toLowerCase()),
          isNull(skills.deletedAt),
        ),
      )
      .limit(1)
      .for('update');
    if (!current) throw new PageServiceError('not_found', 'Skill not found');

    await tx
      .update(skills)
      .set({ deletedAt: new Date(), updatedByType: input.actor.type, updatedById: input.actor.id })
      .where(eq(skills.id, current.id));

    await recordAudit(
      {
        workspaceId: input.workspaceId,
        actorType: input.actor.type,
        actorId: input.actor.id,
        action: 'skill.deleted',
        target: current.id,
        metadata: { space: input.spaceKey, slug: current.slug, name: current.name },
      },
      tx,
    );
    return { slug: current.slug };
  });
}
