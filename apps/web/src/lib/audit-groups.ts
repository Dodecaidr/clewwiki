/**
 * The log read by a person: what the first half of an action's name belongs to.
 * Locks and single requests of agents are most of the rows and rarely what
 * somebody is after, so they are left out until asked for.
 */
export const AUDIT_GROUPS = {
  signin: ['auth', 'two_factor', 'password_reset', 'account'],
  people: ['member', 'invitation', 'access', 'role', 'instance_admin'],
  tokens: ['token'],
  spaces: ['space', 'workspace', 'trackers', 'audit'],
  pages: ['page', 'collab', 'comment', 'note', 'image', 'anchor', 'import'],
  files: ['file', 'folder'],
  skills: ['skill'],
  discussions: ['discussion'],
  releases: ['release', 'stream'],
  claims: ['claim'],
  requests: ['api'],
} as const;

export type AuditGroup = keyof typeof AUDIT_GROUPS;
export const auditGroupNames = Object.keys(AUDIT_GROUPS) as AuditGroup[];

/** What `main` leaves out. */
export const QUIET_PREFIXES: readonly string[] = [...AUDIT_GROUPS.claims, ...AUDIT_GROUPS.requests];

/** Text a spreadsheet would run as a formula is written so that it does not. */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}
