/**
 * How a reader likes the interface drawn: colour theme and page width.
 *
 * Both live in cookies rather than in the account, so the choice applies
 * before sign-in, differs per device, and is known to the server when it
 * renders — no flash of the wrong theme while a script catches up.
 */
export const THEME_COOKIE = 'clewwiki-theme';
export const WIDTH_COOKIE = 'clewwiki-width';

/** How two versions of a page are shown side by side. */
export const COMPARE_COOKIE = 'clewwiki-compare';
/** The browser's time zone, so that dates are the reader's and not the server's. */
export const TIME_ZONE_COOKIE = 'clewwiki-tz';

export const compareViews = ['page', 'source', 'columns'] as const;
export type CompareView = (typeof compareViews)[number];

export function readCompareView(value: string | undefined): CompareView {
  return (compareViews as readonly string[]).includes(value ?? '') ? (value as CompareView) : 'page';
}

/** A zone this server knows, or its own when there is none to go by yet. */
export function readTimeZone(value: string | undefined): string {
  if (value && value.length <= 64) {
    try {
      return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone;
    } catch {
      // Not a time zone: a cookie is only what a browser sent.
    }
  }
  return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export const themes = ['system', 'light', 'dark'] as const;
export type Theme = (typeof themes)[number];

export const widths = ['wide', 'narrow'] as const;
export type Width = (typeof widths)[number];

export function isTheme(value: unknown): value is Theme {
  return typeof value === 'string' && (themes as readonly string[]).includes(value);
}

export function isWidth(value: unknown): value is Width {
  return typeof value === 'string' && (widths as readonly string[]).includes(value);
}

export function readTheme(value: string | undefined): Theme {
  return isTheme(value) ? value : 'system';
}

/** Wide by default: on a large monitor the narrow column wasted most of the screen. */
export function readWidth(value: string | undefined): Width {
  return isWidth(value) ? value : 'wide';
}

/** Max width of a screen; the bar and the footer run from edge to edge. */
export function shellWidthClass(width: Width): string {
  return width === 'wide' ? 'max-w-[96rem]' : 'max-w-[77.5rem]';
}

/**
 * Whether the page is drawn dark right now — the explicit choice on `<html>`
 * first, the system preference only when the reader left it to the system.
 * For client code that has to pick a palette itself (Mermaid).
 */
export function isDarkNow(): boolean {
  if (typeof window === 'undefined') return false;
  const chosen = document.documentElement.dataset.theme;
  if (chosen === 'dark') return true;
  if (chosen === 'light') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

/** Set once an administrator has put the "where to start" card away. */
export const FIRST_STEPS_COOKIE = 'clewwiki_first_steps';
