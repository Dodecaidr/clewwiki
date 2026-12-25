/**
 * How much of the server's time one writer may take with saves.
 *
 * Each save is stopped after a limit of its own, but one process serves
 * everybody, and heavy texts sent one after another would hold it all the same.
 * What a check took is added up for whoever sent it and wears off at a tenth of
 * the speed it came in with, so nobody holds more than a tenth of the server
 * for long. An ordinary save takes milliseconds and never gets near it.
 */

/** Time in hand: three texts that run into the limit, or some dozens of merely large ones. */
const ALLOWANCE_MS = 5_000;
const RECOVERY = 0.1;
const MAX_WRITERS = 10_000;

declare global {
  var __clewwikiSaveTime: Map<string, { spent: number; at: number }> | undefined;
}

function spentBy(writer: string, now: number): number {
  const entry = globalThis.__clewwikiSaveTime?.get(writer);
  return entry ? Math.max(0, entry.spent - (now - entry.at) * RECOVERY) : 0;
}

/** Seconds until this writer may save again, 0 when they may now. */
export function saveWait(writer: string, now: number = Date.now()): number {
  const over = spentBy(writer, now) - ALLOWANCE_MS;
  return over < 0 ? 0 : Math.max(1, Math.ceil(over / RECOVERY / 1000));
}

export function chargeSave(writer: string, ms: number, now: number = Date.now()): void {
  const all = (globalThis.__clewwikiSaveTime ??= new Map());
  const spent = spentBy(writer, now) + ms;
  if (all.size >= MAX_WRITERS && !all.has(writer)) {
    for (const key of all.keys()) if (spentBy(key, now) === 0) all.delete(key);
  }
  all.set(writer, { spent, at: now });
}

/** Tests only. */
export function resetSaveTime(): void {
  globalThis.__clewwikiSaveTime = undefined;
}
