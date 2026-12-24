import 'server-only';

import { and, desc, eq, gte, inArray, lt, notInArray, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { auditLog } from '@clewwiki/db';
import type { AuditLogRow } from '@clewwiki/db';

import { AUDIT_GROUPS, QUIET_PREFIXES } from './audit-groups';
import type { AuditGroup } from './audit-groups';
import { getDatabase } from './db';
import type { DbExecutor } from './db';

export type AuditActorType = 'user' | 'agent';

export interface AuditEntry {
  workspaceId: string;
  actorType: AuditActorType;
  actorId: string;
  /** Dotted verb, e.g. `token.issued`, `api.request`, `auth.rejected`. */
  action: string;
  /** What the action was aimed at: a route, a token id, a page id. */
  target?: string | null;
  metadata?: Record<string, unknown> | null;
}

/**
 * Appends an audit row.
 *
 * Pass `tx` to make the row part of a caller-owned transaction; that is how a
 * write and its audit record end up committing or failing together. Without
 * `tx` the row is written on its own connection, which is the right shape for
 * authentication outcomes, where there is no surrounding write to join.
 */
export async function recordAudit(entry: AuditEntry, tx?: DbExecutor): Promise<void> {
  const db = tx ?? getDatabase();
  await db.insert(auditLog).values({
    workspaceId: entry.workspaceId,
    actorType: entry.actorType,
    actorId: entry.actorId,
    action: entry.action,
    target: entry.target ?? null,
    metadata: entry.metadata ?? null,
  });
}

export interface ListAuditOptions {
  action?: string;
  target?: string;
  since?: Date;
  /** Exclusive, so that a day can be asked for as midnight to midnight. */
  until?: Date;
  actor?: { type: AuditActorType; id: string };
  actorType?: AuditActorType;
  /** `main` is everything but locks and single requests. */
  group?: AuditGroup | 'main';
  /** The id of the last row already read; the answer continues after it. */
  before?: string;
  limit?: number;
}

/**
 * Reads the log back, newest first, scoped to one workspace.
 *
 * The filters are the ones an investigation actually starts from: what happened
 * (`action`, `group`), to what (`target`), by whom, and when. Everything is
 * bounded by `limit` so a long-lived instance cannot be pulled through one
 * request.
 */
export async function listAuditEntries(
  workspaceId: string,
  options: ListAuditOptions = {},
): Promise<AuditLogRow[]> {
  const db = getDatabase();
  const filters: (SQL | undefined)[] = [eq(auditLog.workspaceId, workspaceId)];
  const prefix = sql`split_part(${auditLog.action}, '.', 1)`;

  if (options.action) filters.push(eq(auditLog.action, options.action));
  if (options.target) filters.push(eq(auditLog.target, options.target));
  if (options.since) filters.push(gte(auditLog.createdAt, options.since));
  if (options.until) filters.push(lt(auditLog.createdAt, options.until));
  if (options.actorType) filters.push(eq(auditLog.actorType, options.actorType));
  if (options.actor) {
    filters.push(eq(auditLog.actorType, options.actor.type), eq(auditLog.actorId, options.actor.id));
  }
  if (options.group === 'main') filters.push(notInArray(prefix, [...QUIET_PREFIXES]));
  else if (options.group) filters.push(inArray(prefix, [...AUDIT_GROUPS[options.group]]));
  if (options.before) {
    // Compared inside the database: its clock is finer than a JavaScript date.
    filters.push(
      sql`(${auditLog.createdAt}, ${auditLog.id}) < (select b.created_at, b.id from audit_log b where b.id = ${options.before} and b.workspace_id = ${workspaceId})`,
    );
  }

  return db
    .select()
    .from(auditLog)
    .where(and(...filters))
    .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
    .limit(Math.min(Math.max(options.limit ?? 100, 1), 1000));
}
