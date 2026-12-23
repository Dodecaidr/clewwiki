import 'server-only';

/**
 * Holding a request open until something happens, so an agent that asked
 * another one a question can wait for the answer instead of asking again and
 * again. It looks every two seconds and holds no database connection between
 * looks.
 *
 * Bounded on every side: 25 seconds, which is inside the timeout of the MCP
 * client and of common proxies; two waits per caller and a hundred in the
 * process. A wait that does not fit is not an error — it answers at once with
 * what there is, as a request without `wait` does.
 */

export const MAX_WAIT_SECONDS = 25;
const LOOK_EVERY_MS = 2_000;
const MAX_WAITS = 100;
const MAX_WAITS_PER_CALLER = 2;

declare global {
  var __clewwikiWaits: Map<string, number> | undefined;
}

const pause = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = (): void => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done);
  });

/** Calls `ready` until it answers true, the time is up, or the caller has gone. */
export async function waitUntil(options: {
  caller: string;
  seconds: number;
  signal: AbortSignal;
  ready: () => Promise<boolean>;
  everyMs?: number;
}): Promise<void> {
  if (options.seconds <= 0) return;
  const waits = (globalThis.__clewwikiWaits ??= new Map());
  const mine = waits.get(options.caller) ?? 0;
  let all = 0;
  for (const count of waits.values()) all += count;
  if (mine >= MAX_WAITS_PER_CALLER || all >= MAX_WAITS) return;

  waits.set(options.caller, mine + 1);
  const until = Date.now() + Math.min(options.seconds, MAX_WAIT_SECONDS) * 1000;
  try {
    while (!options.signal.aborted) {
      if (await options.ready()) return;
      const left = until - Date.now();
      if (left <= 0) return;
      await pause(Math.min(options.everyMs ?? LOOK_EVERY_MS, left), options.signal);
    }
  } finally {
    const now = (waits.get(options.caller) ?? 1) - 1;
    if (now <= 0) waits.delete(options.caller);
    else waits.set(options.caller, now);
  }
}
