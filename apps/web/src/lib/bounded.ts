import 'server-only';

import { createHash } from 'node:crypto';
import { createContext, Script } from 'node:vm';

/**
 * Work on somebody's text, with a limit on how long it may take.
 *
 * One process serves everybody, and the Markdown parser is quadratic in more
 * ways than can be listed: marks in a paragraph, lines in a paragraph, brackets
 * after an address. Whatever holds the process holds the whole wiki, so the
 * time is limited and not the text. `node:vm` is here for its timeout alone,
 * which stops synchronous code wherever it is; nothing foreign is run.
 */

/** Saving a page draws it once, and refuses one that takes longer than this. */
export const SAVE_LIMIT_MS = 2_000;
/** Showing one is given more: the server may be busy, and the page was fine when it was saved. */
export const SHOW_LIMIT_MS = 4_000;

/** The text was too much for the time given. */
export class TooSlowError extends Error {}

const context = createContext({ run: undefined as unknown });
const call = new Script('run()');

/** Runs synchronous work and stops it after `ms`. The work must leave nothing half done. */
export function bounded<T>(ms: number, run: () => T): T {
  context.run = run;
  try {
    return call.runInContext(context, { timeout: ms }) as T;
  } catch (error) {
    // A text nested thousands deep runs out of stack before it runs out of time.
    const stopped =
      (error as { code?: unknown } | null)?.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT' ||
      (error instanceof RangeError && error.message.includes('call stack'));
    throw stopped ? new TooSlowError('The text takes too long to read') : error;
  } finally {
    context.run = undefined;
  }
}

/**
 * Texts that ran out of time, and until when that is remembered, so that asking
 * again does not cost it again. Not for long: the clock also runs while the
 * machine is busy with something else.
 */
const slow = new Map<string, number>();
const MAX_REMEMBERED = 1_000;
const SAVE_MEMORY_MS = 60_000;
const SHOW_MEMORY_MS = 10 * 60_000;

function remembered<T>(key: string, memory: number, ms: number, run: () => T): T | null {
  if ((slow.get(key) ?? 0) > Date.now()) return null;
  try {
    return bounded(ms, run);
  } catch (error) {
    if (!(error instanceof TooSlowError)) throw error;
    if (slow.size >= MAX_REMEMBERED) slow.clear();
    slow.set(key, Date.now() + memory);
    return null;
  }
}

const keyOf = (what: string, text: string) => `${what}:${createHash('sha256').update(text).digest('base64')}`;

/** Reads a text to show it; null when that takes too long, now or a moment ago. `what` names the parser it goes through. */
export const boundedText = <T>(what: string, text: string, run: () => T): T | null =>
  remembered(keyOf(what, text), SHOW_MEMORY_MS, SHOW_LIMIT_MS, run);

/** The same for a text about to be saved, which is given less. */
export const boundedSave = <T>(text: string, run: () => T): T | null =>
  remembered(keyOf('save', text), SAVE_MEMORY_MS, SAVE_LIMIT_MS, run);

/** For a file somebody uploads: one of many pages takes its time, one that never ends does not. */
export const FILE_LIMIT_MS = 20_000;
