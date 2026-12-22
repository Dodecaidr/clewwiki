'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { DragEvent, KeyboardEvent } from 'react';

import { TREE_KIND_COOKIE } from '@/lib/pages/tree-filter';
import type { KindFilter } from '@/lib/pages/tree-filter';
import {
  OPEN_ALL_UP_TO,
  branchIds,
  countNodes,
  filterByTitle,
  matches,
  parseOpenState,
  pathTo,
  signalsBelow,
} from '@/lib/pages/tree-view';
import { cn } from '@/lib/utils';

/**
 * One node of the navigation tree.
 *
 * Deliberately narrower than the service's `PageTreeNode`: the sidebar sends
 * its data across the server/client boundary, and there is no reason for a
 * page body or an author id to make that trip.
 */
export interface PageTreeItem {
  id: string;
  title: string;
  path: string;
  kind: 'technical' | 'human';
  /** "Held by Dana since …", ready to display, when somebody holds this page. */
  claimLabel?: string | null;
  /** How many anchors on this page are not fresh, and a label for the badge. */
  staleAnchorCount?: number;
  staleAnchorLabel?: string | null;
  /** Kept only because a page below it matched the filter. */
  through?: boolean;
  children: PageTreeItem[];
}

const kindFilters: KindFilter[] = ['all', 'technical', 'human'];

/**
 * Keeps the pages of one kind and every ancestor needed to reach them. An
 * ancestor of the other kind stays in the tree — dropping it would detach its
 * children — but is drawn dimmed, so the reader sees it is only a way through.
 */
function filterByKind(nodes: PageTreeItem[], kind: KindFilter): PageTreeItem[] {
  if (kind === 'all') return nodes;
  const out: PageTreeItem[] = [];
  for (const node of nodes) {
    const children = filterByKind(node.children, kind);
    if (node.kind === kind) out.push({ ...node, children });
    else if (children.length > 0) out.push({ ...node, children, through: true });
  }
  return out;
}

const MEMORY_EVENT = 'clewwiki-tree-memory';

/**
 * What the reader opened and closed, kept in this browser. Storage can be full
 * or forbidden; the tree then works from memory until the page is reloaded.
 */
function useStored(key: string): [string | null, (value: string) => void] {
  const fallback = useRef<string | null>(null);
  const subscribe = useCallback((notify: () => void) => {
    window.addEventListener('storage', notify);
    window.addEventListener(MEMORY_EVENT, notify);
    return () => {
      window.removeEventListener('storage', notify);
      window.removeEventListener(MEMORY_EVENT, notify);
    };
  }, []);
  const read = useCallback(() => {
    try {
      return window.localStorage.getItem(key) ?? fallback.current;
    } catch {
      return fallback.current;
    }
  }, [key]);
  const value = useSyncExternalStore(subscribe, read, () => null);
  const write = useCallback(
    (next: string) => {
      fallback.current = next;
      try {
        window.localStorage.setItem(key, next);
      } catch {
        // Kept in `fallback` for this visit.
      }
      window.dispatchEvent(new Event(MEMORY_EVENT));
    },
    [key],
  );
  return [value, write];
}

interface TreeContext {
  activeId: string | null;
  hrefBase: string;
  addHref: string | null;
  isOpen: (node: PageTreeItem) => boolean;
  toggle: (node: PageTreeItem) => void;
  /** Null when pages cannot be dragged: no right to, or the tree shows only part of them. */
  arrange: {
    dragged: string | null;
    drag: (id: string | null) => void;
    /** Whether the dragged page can go to this one: not to itself or below itself. */
    accepts: (node: PageTreeItem) => boolean;
    place: (parentId: string | null, after: string | null | undefined) => void;
  } | null;
}

type DropZone = 'before' | 'inside' | 'after';

/** The upper and lower quarters of a row are the gaps beside it, the middle is the page itself. */
function zoneOf(event: DragEvent<HTMLElement>): DropZone {
  const box = event.currentTarget.getBoundingClientRect();
  const at = (event.clientY - box.top) / box.height;
  return at < 0.25 ? 'before' : at > 0.75 ? 'after' : 'inside';
}

function TreeRow({
  node,
  depth,
  tree,
  parentId,
  previousId,
}: {
  node: PageTreeItem;
  depth: number;
  tree: TreeContext;
  parentId: string | null;
  previousId: string | null;
}) {
  const t = useTranslations('pages');
  const [zone, setZone] = useState<DropZone | null>(null);
  const { arrange } = tree;
  const branch = node.children.length > 0;
  const open = branch && tree.isOpen(node);
  const active = node.id === tree.activeId;
  const hidden = branch && !open ? signalsBelow(node) : { stale: 0, claims: 0 };
  const stale = (node.staleAnchorCount ?? 0) + hidden.stale;
  const staleLabel =
    hidden.stale > 0 ? t('treeStaleInside', { count: stale }) : (node.staleAnchorLabel ?? undefined);
  const claimLabel = node.claimLabel ?? (hidden.claims > 0 ? t('treeClaimsInside', { count: hidden.claims }) : null);

  function onKeyDown(event: KeyboardEvent<HTMLLIElement>) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'ArrowRight') {
      if (branch && !open) tree.toggle(node);
    } else if (open) {
      tree.toggle(node);
    } else {
      event.currentTarget.parentElement?.closest('li')?.querySelector<HTMLElement>('a')?.focus();
    }
  }

  return (
    <li className="grid min-w-0 gap-0.5" onKeyDown={onKeyDown}>
      <div
        draggable={arrange !== null}
        onDragStart={
          arrange
            ? (event) => {
                event.dataTransfer.effectAllowed = 'move';
                // The type alone tells a page from a file dragged in from outside.
                event.dataTransfer.setData('application/x-clewwiki-page', node.id);
                arrange.drag(node.id);
              }
            : undefined
        }
        onDragEnd={() => {
          arrange?.drag(null);
          setZone(null);
        }}
        onDragOver={(event) => {
          if (!arrange?.accepts(node)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          setZone(zoneOf(event));
        }}
        onDragLeave={() => setZone(null)}
        onDrop={(event) => {
          setZone(null);
          if (!arrange?.accepts(node)) return;
          event.preventDefault();
          const where = zoneOf(event);
          if (where === 'inside') arrange.place(node.id, undefined);
          else if (where === 'before') arrange.place(parentId, previousId);
          // Below an open branch is the first place inside it: that is where the gap is.
          else if (open) arrange.place(node.id, null);
          else arrange.place(parentId, node.id);
        }}
        className={cn(
          'group flex min-w-0 items-center rounded-(--radius-base) text-sm hover:bg-secondary max-lg:min-h-11',
          active && 'bg-secondary',
          arrange?.dragged === node.id && 'opacity-50',
          zone === 'inside' && 'bg-secondary outline-2 -outline-offset-2 outline-primary',
          zone === 'before' && 'shadow-[0_-2px_0_0_var(--primary)]',
          zone === 'after' && 'shadow-[0_2px_0_0_var(--primary)]',
        )}
      >
        {branch ? (
          <button
            type="button"
            aria-expanded={open}
            aria-label={t(open ? 'treeCollapse' : 'treeExpand', { title: node.title })}
            onClick={() => tree.toggle(node)}
            className="flex size-6 shrink-0 items-center justify-center rounded-(--radius-base) text-muted-foreground hover:text-foreground max-lg:size-11"
          >
            <span aria-hidden className={cn('text-[10px] transition-transform motion-reduce:transition-none', open && 'rotate-90')}>
              ▶
            </span>
          </button>
        ) : (
          <span aria-hidden className="w-6 shrink-0 max-lg:w-11" />
        )}
        <Link
          href={`${tree.hrefBase}/${node.id}`}
          // The row is what is dragged, not the address in it.
          draggable={false}
          aria-current={active ? 'page' : undefined}
          title={`${node.title}\n${node.path}`}
          className={cn(
            // min-w-0 down the whole chain: without it a long title widens the
            // grid track past the sidebar and is drawn over the page beside it.
            'flex min-w-0 flex-1 items-center gap-1 py-1 pr-2',
            active
              ? 'font-medium text-foreground'
              : depth === 0 && branch
                ? 'font-medium text-foreground'
                : 'text-muted-foreground',
            node.through && !active && 'opacity-60',
          )}
        >
          <span className="min-w-0 truncate max-lg:line-clamp-2 max-lg:whitespace-normal">{node.title}</span>
          {stale > 0 ? (
            // The count, not a dot: "3 anchors out of date" is a different
            // thing to walk into than "something here changed".
            <span
              role="img"
              aria-label={staleLabel}
              title={staleLabel}
              className="inline-flex shrink-0 items-center rounded-(--radius-base) border border-destructive/40 bg-destructive/10 px-1 text-[10px] font-medium leading-4"
            >
              {stale}
            </span>
          ) : null}
          {claimLabel ? (
            // A held page is marked where the reader already is, rather than
            // only on the presence board: the point of the badge is to be
            // seen before the edit button is clicked.
            <span
              role="img"
              aria-label={claimLabel}
              title={claimLabel}
              className="inline-block size-1.5 shrink-0 rounded-full bg-primary"
            />
          ) : null}
        </Link>
        {tree.addHref ? (
          <Link
            href={`${tree.addHref}?parent=${node.id}`}
            aria-label={t('treeAddUnder', { title: node.title })}
            title={t('addChild')}
            className="flex size-6 shrink-0 items-center justify-center rounded-(--radius-base) text-muted-foreground opacity-0 hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 max-lg:hidden"
          >
            <span aria-hidden>+</span>
          </Link>
        ) : null}
      </div>
      {open ? <TreeLevel nodes={node.children} depth={depth + 1} tree={tree} parentId={node.id} /> : null}
    </li>
  );
}

function TreeLevel({
  nodes,
  depth,
  tree,
  parentId = null,
}: {
  nodes: PageTreeItem[];
  depth: number;
  tree: TreeContext;
  parentId?: string | null;
}) {
  return (
    <ul className={cn('grid min-w-0 gap-0.5', depth > 0 && depth <= 5 && 'ml-3 border-l border-border')}>
      {nodes.map((node, index) => {
        // Beside itself a page has not moved, so its own neighbour is skipped.
        const before = nodes.slice(0, index).filter((entry) => entry.id !== tree.arrange?.dragged);
        return (
          <TreeRow
            key={node.id}
            node={node}
            depth={depth}
            tree={tree}
            parentId={parentId}
            previousId={before.at(-1)?.id ?? null}
          />
        );
      })}
    </ul>
  );
}

/**
 * The navigation tree, rendered from data the server already had. Which entry
 * is current comes from the URL rather than from a prop, so the tree can live
 * in the layout and survive navigation between pages without being re-fetched.
 *
 * A small tree is open; a larger one shows its top level and the way to the
 * current page, plus whatever this reader opened before.
 */
export function PageTree({
  nodes,
  emptyLabel,
  hrefBase,
  addHref = null,
  canArrange = false,
  searchHref,
  storageKey,
  initialKind = 'all',
}: {
  nodes: PageTreeItem[];
  emptyLabel: string;
  /** Where a page of this tree lives, without the id: `/spaces/KEY/pages`. */
  hrefBase: string;
  /** Where a new page is written, for somebody who may write one. */
  addHref?: string | null;
  /** Whether this reader may drag pages to other places. */
  canArrange?: boolean;
  /** Full-text search in this space, to which the filter's words are added. */
  searchHref: string;
  /** Where this browser remembers what was opened. */
  storageKey: string;
  /** The filter remembered in a cookie, read by the server so both renders agree. */
  initialKind?: KindFilter;
}) {
  const t = useTranslations('pages');
  const router = useRouter();
  const pathname = usePathname();
  const match = /\/pages\/([0-9a-f-]{36})(?:\/|$)/.exec(pathname ?? '');
  const activeId = match?.[1] ?? null;
  const [kind, setKind] = useState<KindFilter>(initialKind);
  const [query, setQuery] = useState('');
  const [stored, store] = useStored(storageKey);
  // The way to the current page is open without being remembered; closing part
  // of it holds until the reader goes to another page.
  const [closedWay, setClosedWay] = useState<{ page: string | null; ids: string[] }>({ page: null, ids: [] });
  const container = useRef<HTMLDivElement>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const [placing, setPlacing] = useState<'idle' | 'busy' | 'failed'>('idle');

  const remembered = useMemo(() => parseOpenState(stored), [stored]);
  const total = useMemo(() => countNodes(nodes), [nodes]);
  const way = useMemo(() => pathTo(nodes, activeId), [nodes, activeId]);
  const filtering = query.trim() !== '';
  const ofKind = useMemo(() => filterByKind(nodes, kind), [nodes, kind]);
  const shown = useMemo(() => filterByTitle(ofKind, query), [ofKind, query]);
  const found = useMemo(() => (filtering ? matches(shown) : []), [filtering, shown]);

  useEffect(() => {
    // Only the sidebar's own scroll: the page must stay where the reader is.
    const box = container.current?.closest<HTMLElement>('[data-tree-scroll]');
    const row = container.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!box || !row) return;
    const outer = box.getBoundingClientRect();
    const inner = row.getBoundingClientRect();
    if (inner.top < outer.top || inner.bottom > outer.bottom) {
      box.scrollTop += inner.top - outer.top - outer.height / 3;
    }
  }, [activeId]);

  if (nodes.length === 0) {
    return <p className="px-2 py-1 text-sm text-muted-foreground">{emptyLabel}</p>;
  }

  const isOpen = (node: PageTreeItem): boolean => {
    if (filtering) return true;
    if (way.includes(node.id)) return !(closedWay.page === activeId && closedWay.ids.includes(node.id));
    return remembered[node.id] ?? total <= OPEN_ALL_UP_TO;
  };
  const toggle = (node: PageTreeItem) => {
    if (filtering) return;
    const open = !isOpen(node);
    if (way.includes(node.id)) {
      const ids = closedWay.page === activeId ? closedWay.ids : [];
      setClosedWay({ page: activeId, ids: open ? ids.filter((id) => id !== node.id) : [...ids, node.id] });
    }
    store(JSON.stringify({ ...remembered, [node.id]: open }));
  };
  async function place(parentId: string | null, after: string | null | undefined) {
    const id = dragged;
    setDragged(null);
    if (id === null) return;
    const from = pathTo(nodes, id).at(-1) ?? null;
    if (parentId === from && after === undefined) return;
    setPlacing('busy');
    const response = await fetch(`/api/v1/pages/${id}/place`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(parentId === from ? {} : { parent_id: parentId }),
        ...(after === undefined ? {} : { after }),
      }),
    }).catch(() => null);
    setPlacing(response?.ok ? 'idle' : 'failed');
    if (response?.ok) router.refresh();
  }
  // Part of the tree hides neighbours, so a place in it would not be the place meant.
  const arrange =
    canArrange && !filtering && kind === 'all' && placing !== 'busy'
      ? {
          dragged,
          drag: setDragged,
          accepts: (node: PageTreeItem) =>
            dragged !== null && node.id !== dragged && !pathTo(nodes, node.id).includes(dragged),
          place: (parentId: string | null, after: string | null | undefined) => void place(parentId, after),
        }
      : null;
  const branches = branchIds(nodes);
  const anyOpen = branches.some(
    (id) => !way.includes(id) && (remembered[id] ?? total <= OPEN_ALL_UP_TO),
  );
  const setAll = (open: boolean) => {
    setClosedWay({ page: null, ids: [] });
    store(JSON.stringify(Object.fromEntries(branches.map((id) => [id, open]))));
  };

  return (
    <div ref={container} className="grid min-w-0 gap-2">
      <input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && query !== '') {
            event.preventDefault();
            event.stopPropagation();
            setQuery('');
          } else if (event.key === 'Enter' && found[0]) {
            router.push(`${hrefBase}/${found[0].id}`);
          }
        }}
        aria-label={t('treeSearchLabel')}
        placeholder={t('treeSearchPlaceholder')}
        className="h-8 w-full min-w-0 rounded-(--radius-base) border border-input bg-transparent px-2 text-sm placeholder:text-muted-foreground max-lg:h-11 max-lg:text-base"
      />
      <div className="flex flex-wrap items-center gap-1 text-xs">
        <div role="group" aria-label={t('treeFilterLabel')} className="flex flex-wrap gap-1">
          {kindFilters.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={option === kind}
              onClick={() => {
                setKind(option);
                // A per-browser convenience, not a setting: a plain cookie the
                // layout reads on the next request.
                document.cookie = `${TREE_KIND_COOKIE}=${option}; path=/; max-age=31536000; samesite=lax`;
              }}
              className={cn(
                'min-h-6 rounded-full border px-2 max-lg:min-h-9 max-lg:px-3',
                option === kind
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border text-muted-foreground hover:text-foreground',
              )}
            >
              {option === 'all' ? t('treeFilterAll') : t(`kind_${option}`)}
            </button>
          ))}
        </div>
        {branches.length > 0 && !filtering ? (
          <button
            type="button"
            onClick={() => setAll(!anyOpen)}
            className="ml-auto min-h-6 text-muted-foreground underline-offset-2 hover:text-foreground hover:underline max-lg:min-h-9"
          >
            {t(anyOpen ? 'treeCollapseAll' : 'treeExpandAll')}
          </button>
        ) : null}
      </div>
      <p role="status" className={cn('px-2 text-xs text-muted-foreground', !(filtering && found.length > 0) && 'sr-only')}>
        {filtering ? t('treeFound', { count: found.length, total }) : ''}
      </p>
      {placing === 'failed' ? (
        <p role="alert" className="px-2 text-xs text-destructive">
          {t('treePlaceFailed')}
        </p>
      ) : null}
      {shown.length > 0 ? (
        <TreeLevel nodes={shown} depth={0} tree={{ activeId, hrefBase, addHref, isOpen, toggle, arrange }} />
      ) : filtering ? (
        <p className="px-2 py-1 text-sm text-muted-foreground">
          {t('treeNothing')}{' '}
          <Link
            href={`${searchHref}&q=${encodeURIComponent(query.trim())}`}
            className="text-foreground underline underline-offset-2"
          >
            {t('treeSearchText')}
          </Link>
        </p>
      ) : (
        <p className="px-2 py-1 text-sm text-muted-foreground">{t('treeFilterNone')}</p>
      )}
    </div>
  );
}
