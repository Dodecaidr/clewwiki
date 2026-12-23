/**
 * What a test puts in place of `@/lib/session`.
 *
 * The module has three ways in — the session, and the session of somebody who may
 * write or comment — and a mock that answers only the first would make every content
 * action look unauthenticated. Both are built here from the one thing a test
 * supplies, with the same rule the real module applies: a viewer is nobody to
 * an action that writes.
 */
export function sessionModuleMock<T>(current: () => Promise<T> | T): {
  getSessionContext: () => Promise<T>;
  getWriterSession: () => Promise<T | null>;
  getCommenterSession: () => Promise<T | null>;
} {
  // Tests describe a session as loosely as they need to; only these two are read here.
  const read = (session: T) => (typeof session === 'object' && session !== null ? session : {}) as { role?: unknown; canComment?: unknown };
  return {
    getSessionContext: async () => current(),
    getWriterSession: async () => {
      const session = await current();
      return session && read(session).role !== 'viewer' ? session : null;
    },
    getCommenterSession: async () => {
      const session = await current();
      return session && (read(session).role !== 'viewer' || read(session).canComment === true) ? session : null;
    },
  };
}
