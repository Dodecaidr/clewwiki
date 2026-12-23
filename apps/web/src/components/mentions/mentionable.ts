import type { Mentionable } from '@/lib/mentions/suggest';

/** A list is asked for once a minute at most, and only by somebody who typed `@`. */
const KEEP_MS = 60_000;
const lists = new Map<string, { at: number; names: Promise<Mentionable[]> }>();

/** The space of the address being shown, which is the space a text on it belongs to. */
export function spaceOfPath(pathname: string): string | null {
  return /^\/spaces\/([A-Za-z0-9]{2,10})(?:\/|$)/.exec(pathname)?.[1]?.toUpperCase() ?? null;
}

export function loadMentionable(space: string): Promise<Mentionable[]> {
  const kept = lists.get(space);
  if (kept && Date.now() - kept.at < KEEP_MS) return kept.names;
  const names = fetch(`/api/v1/mentionable?space=${space}`)
    .then((response) => (response.ok ? (response.json() as Promise<{ mentionable: Mentionable[] }>) : null))
    .then((answer) => answer?.mentionable ?? [])
    .catch(() => {
      // Typing goes on without the list, and the next `@` asks again.
      lists.delete(space);
      return [];
    });
  lists.set(space, { at: Date.now(), names });
  return names;
}
