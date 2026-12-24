/**
 * What went wrong since the server started, for the status screen.
 *
 * Every failure the application reports goes to the log as `[area] what
 * failed`, followed by the error itself. Only that first line is kept here: the
 * error can quote an address or a query, and belongs in the log alone.
 */

export interface Failure {
  at: Date;
  area: string;
  text: string;
  /** How many times in a row the same thing was reported. */
  count: number;
}

const KEPT = 50;
const LINE = /^\[([a-z-]{1,30})\] (.{1,300})/;

declare global {
  var __clewwikiFailures: { list: Failure[]; watching: boolean } | undefined;
}

function book(): { list: Failure[]; watching: boolean } {
  return (globalThis.__clewwikiFailures ??= { list: [], watching: false });
}

export function noteFailure(line: unknown, now: Date = new Date()): void {
  const match = typeof line === 'string' ? LINE.exec(line) : null;
  if (!match) return;
  const [, area, text] = match as unknown as [string, string, string];
  const { list } = book();
  const last = list[0];
  if (last && last.area === area && last.text === text) {
    list[0] = { ...last, at: now, count: last.count + 1 };
    return;
  }
  list.unshift({ at: now, area, text, count: 1 });
  list.length = Math.min(list.length, KEPT);
}

/** Listens to what is written to the error log; the log itself stays as it was. */
export function watchFailures(target: Pick<Console, 'error'> = console): void {
  const state = book();
  if (state.watching) return;
  state.watching = true;
  const write = target.error.bind(target);
  target.error = (...args: unknown[]) => {
    noteFailure(args[0]);
    write(...args);
  };
}

/** The newest first. */
export function listFailures(): Failure[] {
  return [...book().list];
}
