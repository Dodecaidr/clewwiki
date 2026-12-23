import { describe, expect, it } from 'vitest';

import { draftsKey, dropDraft, MAX_DRAFTS, parseDrafts, saveDraft } from '@/lib/pages/drafts';
import type { PageDraft } from '@/lib/pages/drafts';
import { alternativesOf, otherLayout, searchTerms, within } from '@/lib/pages/search-terms';
import { randomId } from '@/lib/random-id';

function memory(limit = Infinity) {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (value.length > limit) throw new Error('QuotaExceededError');
      values.set(key, value);
    },
    removeItem: (key: string) => void values.delete(key),
  };
}

const draft = (id: string, savedAt: number, body = 'text'): PageDraft => ({
  id,
  savedAt,
  title: '',
  segment: '',
  parentId: '',
  kind: 'human',
  summary: '',
  body,
});

describe('drafts of new pages', () => {
  const key = draftsKey('user', 'DOCS');

  it('keeps the newest ones, one entry per draft, and forgets an emptied one', () => {
    const store = memory();
    for (let i = 0; i < MAX_DRAFTS + 3; i += 1) saveDraft(store, key, draft(`d${i}`, i));
    expect(parseDrafts(store.getItem(key))).toHaveLength(MAX_DRAFTS);
    expect(parseDrafts(store.getItem(key))[0]?.id).toBe(`d${MAX_DRAFTS + 2}`);
    saveDraft(store, key, draft(`d${MAX_DRAFTS + 2}`, 99, '  '));
    expect(parseDrafts(store.getItem(key)).some((entry) => entry.id === `d${MAX_DRAFTS + 2}`)).toBe(false);
    for (const entry of parseDrafts(store.getItem(key))) dropDraft(store, key, entry.id);
    expect(store.getItem(key)).toBeNull();
  });

  it('is kept apart by person and space, and survives what it cannot read', () => {
    expect(draftsKey('a', 'DOCS')).not.toBe(draftsKey('b', 'DOCS'));
    for (const broken of ['{', '{}', '[null]', '[{"id":"x"}]', null]) expect(parseDrafts(broken)).toEqual([]);
    expect(saveDraft(memory(10), key, draft('d', 1))).toBe(false);
  });
});

describe('words of a search', () => {
  it('reads a word typed on the other layout', () => {
    expect(otherLayout('ljrevtyn')).toBe('документ');
    expect(otherLayout('ызфсу')).toBe('space');
    expect(otherLayout('2026')).toBeNull();
    expect(searchTerms('Учёт: учёт, 2026!')).toEqual(['учет', '2026']);
  });

  it('takes a word one or two letters away, and never for a short one', () => {
    expect(within('резрв', 'резерв', 1)).toBe(true);
    expect(within('резевр', 'резерв', 1)).toBe(true);
    expect(within('резерв', 'релиз', 1)).toBe(false);
    expect(alternativesOf('api', ['app'])).not.toContain('app');
    expect(alternativesOf('докуметн', ['документация'])).toContain('документация');
    const related = alternativesOf('командировочные', ['командировок', 'команда']);
    expect(related).toContain('командировок');
    expect(related).not.toContain('команда');
  });
});

it('makes identifiers where the page is served without encryption', () => {
  expect(randomId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(randomId()).not.toBe(randomId());
});
