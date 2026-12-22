/**
 * What the sidebar tree shows: which branches are open, what a title filter
 * leaves, and what a closed branch still has to say. Kept free of React so the
 * rules can be tested on their own.
 */
export interface TreeNodeLike<T> {
  id: string;
  title: string;
  path: string;
  children: T[];
}

/** Up to this many pages the whole tree is open: there is nothing to hide. */
export const OPEN_ALL_UP_TO = 20;

/** What the reader opened and closed by hand, by page id. */
export type OpenState = Record<string, boolean>;

export function treeStorageKey(userId: string, spaceKey: string): string {
  return `clewwiki-tree:${userId}:${spaceKey}`;
}

/** Storage is the reader's own and may hold anything, so it is read warily. */
export function parseOpenState(raw: string | null): OpenState {
  if (!raw) return {};
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean'),
    );
  } catch {
    return {};
  }
}

export function countNodes<T extends TreeNodeLike<T>>(nodes: T[]): number {
  return nodes.reduce((sum, node) => sum + 1 + countNodes(node.children), 0);
}

/** The ids from the root down to the parent of `id`; empty when it is not here. */
export function pathTo<T extends TreeNodeLike<T>>(nodes: T[], id: string | null): string[] {
  if (id === null) return [];
  for (const node of nodes) {
    if (node.id === id) return [];
    const below = pathTo(node.children, id);
    if (below.length > 0 || node.children.some((child) => child.id === id)) return [node.id, ...below];
  }
  return [];
}

/** Every page that has pages under it. */
export function branchIds<T extends TreeNodeLike<T>>(nodes: T[]): string[] {
  return nodes.flatMap((node) => (node.children.length > 0 ? [node.id, ...branchIds(node.children)] : []));
}

/** Case and «ё» do not tell two titles apart for somebody typing one. */
export function foldTitle(value: string): string {
  return value.toLowerCase().replaceAll('ё', 'е').trim();
}

/**
 * The pages whose title or path contains the words, with the ancestors needed
 * to reach them. An ancestor that does not match itself is marked `through`.
 */
export function filterByTitle<T extends TreeNodeLike<T> & { through?: boolean }>(nodes: T[], query: string): T[] {
  const words = foldTitle(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return nodes;
  const keep = (list: T[]): T[] =>
    list.flatMap((node) => {
      const text = foldTitle(`${node.title} ${node.path}`);
      const children = keep(node.children);
      const hit = !node.through && words.every((word) => text.includes(word));
      if (!hit && children.length === 0) return [];
      return [{ ...node, children, through: !hit }];
    });
  return keep(nodes);
}

/** The pages a filter found, in the order they are drawn. */
export function matches<T extends TreeNodeLike<T> & { through?: boolean }>(nodes: T[]): T[] {
  return nodes.flatMap((node) => [...(node.through ? [] : [node]), ...matches(node.children)]);
}

export interface HiddenSignals {
  stale: number;
  claims: number;
}

/** What closing a branch would hide: outdated anchors and held pages below it. */
export function signalsBelow<
  T extends TreeNodeLike<T> & { staleAnchorCount?: number; claimLabel?: string | null },
>(node: T): HiddenSignals {
  return node.children.reduce<HiddenSignals>(
    (sum, child) => {
      const below = signalsBelow(child);
      return {
        stale: sum.stale + (child.staleAnchorCount ?? 0) + below.stale,
        claims: sum.claims + (child.claimLabel ? 1 : 0) + below.claims,
      };
    },
    { stale: 0, claims: 0 },
  );
}
