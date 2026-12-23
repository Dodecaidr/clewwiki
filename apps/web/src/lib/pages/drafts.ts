/**
 * New pages somebody started writing and has not created yet, kept in their
 * browser. A page being edited has a live session on the server for this; a new
 * one has no page there to keep it with, and a crashed tab used to take it.
 *
 * Under the person's id, so that two people sharing a browser are not offered
 * each other's text.
 */

export interface PageDraft {
  id: string;
  savedAt: number;
  title: string;
  segment: string;
  parentId: string;
  kind: 'technical' | 'human';
  summary: string;
  body: string;
}

/** The oldest go first past this many. */
export const MAX_DRAFTS = 10;

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const draftsKey = (userId: string, spaceKey: string): string => `clewwiki:new-pages:${userId}:${spaceKey}`;

/** What the stored text holds, newest first; anything unreadable is left out. */
export function parseDrafts(raw: string | null): PageDraft[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value
      .filter((entry): entry is PageDraft => {
        const draft = entry as Partial<PageDraft> | null;
        return (
          typeof draft === 'object' &&
          draft !== null &&
          (['id', 'title', 'segment', 'parentId', 'summary', 'body'] as const).every((key) => typeof draft[key] === 'string') &&
          typeof draft.savedAt === 'number' &&
          (draft.kind === 'human' || draft.kind === 'technical')
        );
      })
      .sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}

function write(store: Store, key: string, drafts: PageDraft[]): void {
  if (drafts.length === 0) store.removeItem(key);
  else store.setItem(key, JSON.stringify(drafts));
}

/** Keeps a draft, or forgets it once nothing is written in it. False when the browser has no room. */
export function saveDraft(store: Store, key: string, draft: PageDraft): boolean {
  const others = parseDrafts(store.getItem(key)).filter((entry) => entry.id !== draft.id);
  const empty = [draft.title, draft.body, draft.summary].every((text) => text.trim() === '');
  try {
    write(store, key, empty ? others : [draft, ...others].slice(0, MAX_DRAFTS));
    return true;
  } catch {
    return false;
  }
}

export function dropDraft(store: Store, key: string, id: string): void {
  write(
    store,
    key,
    parseDrafts(store.getItem(key)).filter((entry) => entry.id !== id),
  );
}
