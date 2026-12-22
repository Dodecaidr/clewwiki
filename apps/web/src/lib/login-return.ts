/**
 * Coming back to where a person was going after they sign in.
 *
 * `proxy.ts` puts the requested address into `REQUEST_PATH_HEADER`, because a
 * server component cannot read it any other way. It is only ever used through
 * `safeNext`, so an address that leaves this site is never followed.
 */
export const REQUEST_PATH_HEADER = 'x-clewwiki-path';

const MAX_NEXT = 500;

/** Only a path on this site: `//host` and absolute URLs would make sign-in an open redirect. */
export function safeNext(value: unknown): string {
  if (typeof value !== 'string' || value.length > MAX_NEXT) return '/';
  // Browsers drop control characters and read a backslash as a slash.
  if (!/^\/(?![/\\])/.test(value) || /[\u0000-\u001f\\]/.test(value)) return '/';
  return value;
}

export function loginHrefFor(path: string | null): string {
  const next = safeNext(path);
  return next === '/' || /^\/login(?:[/?]|$)/.test(next) ? '/login' : `/login?next=${encodeURIComponent(next)}`;
}
