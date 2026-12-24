import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { isSkillSlug } from '@clewwiki/content/skill';

vi.mock('server-only', () => ({}));

import en from '../messages/en.json';
import ru from '../messages/ru.json';
import { inspectSkillFile } from '@/lib/skills/inspect';
import { textOf } from '@/lib/skills/package';
import { readShippedSkills } from '@/lib/skills/shipped';

const skills = await readShippedSkills();
const script = path.join(process.cwd(), 'skills/01-readable-core/scripts/readcheck.py');

const python = (() => {
  try {
    execFileSync('python3', ['--version']);
    return true;
  } catch {
    return false;
  }
})();
const check = (text: string, ...options: string[]): string =>
  execFileSync('python3', ['-B', script, ...options, '-'], { input: text, encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });

describe('the skills that ship with clewwiki', () => {
  it('are the six of the set, and each can be stored and is described in both languages', () => {
    expect(skills.map((skill) => skill.slug)).toEqual([
      '00-readable-docs-orchestrator',
      '01-readable-core',
      '02-readable-tasks',
      '03-readable-docs',
      '04-readable-reports',
      '05-readable-slides',
    ]);
    for (const skill of skills) {
      expect(isSkillSlug(skill.slug)).toBe(true);
      expect(skill.name).toBe(skill.slug);
      expect(en.skills).toHaveProperty([`shipped_${skill.slug}`]);
      expect(ru.skills).toHaveProperty([`shipped_${skill.slug}`]);
    }
  });

  it('have nothing for a person to look at but the one script', () => {
    const findings = skills.flatMap((skill) => [
      ...inspectSkillFile('SKILL.md', skill.body),
      ...skill.files.flatMap((file) => inspectSkillFile(file.path, textOf(file.data) ?? '')),
    ]);
    expect(findings.map((finding) => `${finding.kind} ${finding.path}`)).toEqual(['program scripts/readcheck.py']);
  });

  it('point only at files and skills that are there', () => {
    const slugs = new Set(skills.map((skill) => skill.slug));
    for (const skill of skills) {
      const files = new Set(skill.files.map((file) => file.path));
      for (const [, name] of skill.body.matchAll(/`(references\/[a-z-]+\.md)`/g)) expect(files, `${skill.slug}: ${name}`).toContain(name);
      for (const [name] of skill.body.matchAll(/\b0\d-readable-[a-z-]+/g)) expect(slugs, skill.slug).toContain(name);
    }
  });
});

describe.skipIf(!python)('readcheck.py', () => {
  it('finds what a template left unfilled and leaves generics and markup alone', () => {
    expect(check('Сейчас: <…>\n- [ ] …\n')).toContain('hints: 2');
    expect(check('Map<string, number> and <b>bold</b>\n<!-- <note> -->\n')).toContain('hints: 0');
  });

  it('asks a page for its owner by the label, not by the word', () => {
    const page = '# Release to production\n\nThe product owner asked. We checked nothing.\n';
    expect(check(page, '--type', 'page')).toContain('an owner');
    expect(check(`${page}\nOwner: Ann · Checked: 2026-01-01\n`, '--type', 'page')).not.toContain('not found');
  });

  it('reads a very long line without stalling', () => {
    const from = Date.now();
    check(`${'!['.repeat(100_000)}\n${'<a '.repeat(70_000)}\n`);
    expect(Date.now() - from).toBeLessThan(5_000);
  });
});
