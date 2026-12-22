import { describe, expect, it } from 'vitest';

import {
  branchIds,
  countNodes,
  filterByTitle,
  matches,
  parseOpenState,
  pathTo,
  signalsBelow,
} from '@/lib/pages/tree-view';

interface Node {
  id: string;
  title: string;
  path: string;
  children: Node[];
  through?: boolean;
  staleAnchorCount?: number;
  claimLabel?: string | null;
}
const page = (id: string, title: string, children: Node[] = [], extra: Partial<Node> = {}): Node => ({
  id,
  title,
  path: `/${id}`,
  children,
  ...extra,
});
const tree = [
  page('arch', 'Архитектура', [
    page('auth', 'Авторизация', [page('tokens', 'Учёт токенов', [], { staleAnchorCount: 2, claimLabel: 'held' })]),
    page('store', 'Хранилище', [], { staleAnchorCount: 1 }),
  ]),
  page('rules', 'Регламенты'),
];

describe('the sidebar tree', () => {
  it('knows the way to a page, and that a root has none', () => {
    expect(pathTo(tree, 'tokens')).toEqual(['arch', 'auth']);
    expect(pathTo(tree, 'rules')).toEqual([]);
    expect(pathTo(tree, 'nowhere')).toEqual([]);
    expect(pathTo(tree, null)).toEqual([]);
  });

  it('counts pages and lists branches', () => {
    expect(countNodes(tree)).toBe(5);
    expect(branchIds(tree)).toEqual(['arch', 'auth']);
  });

  it('filters by title without regard to case or ё, and keeps the way to a match', () => {
    const found = filterByTitle(tree, 'УЧЕТ');
    expect(matches(found).map((node) => node.id)).toEqual(['tokens']);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ id: 'arch', through: true });
    expect(filterByTitle(tree, 'нет такой')).toEqual([]);
    expect(filterByTitle(tree, '  ')).toBe(tree);
  });

  it('matches every word, and the path as well as the title', () => {
    expect(matches(filterByTitle(tree, 'токен учёт')).map((node) => node.id)).toEqual(['tokens']);
    expect(matches(filterByTitle(tree, '/store')).map((node) => node.id)).toEqual(['store']);
  });

  it('does not offer a page another filter already dimmed', () => {
    const dimmed = [page('arch', 'Архитектура', [page('auth', 'Архитектура входа')], { through: true })];
    expect(matches(filterByTitle(dimmed, 'архитектура')).map((node) => node.id)).toEqual(['auth']);
  });

  it('adds up what a closed branch hides', () => {
    expect(signalsBelow(tree[0]!)).toEqual({ stale: 3, claims: 1 });
    expect(signalsBelow(tree[1]!)).toEqual({ stale: 0, claims: 0 });
  });

  it('reads a damaged memory as an empty one', () => {
    expect(parseOpenState(null)).toEqual({});
    expect(parseOpenState('{oops')).toEqual({});
    expect(parseOpenState('[1]')).toEqual({});
    expect(parseOpenState('{"a":true,"b":"yes","c":false}')).toEqual({ a: true, c: false });
  });
});
