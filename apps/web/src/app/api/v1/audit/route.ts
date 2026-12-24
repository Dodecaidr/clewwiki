import { z } from 'zod';

import { apiError, apiJson, serviceErrorResponse, validationError } from '@/lib/api-response';
import { authenticateRequest, requireScopes, requireWorkspace } from '@/lib/api-auth';
import { listAuditEntries, recordAudit } from '@/lib/audit';
import type { ListAuditOptions } from '@/lib/audit';
import { auditGroupNames, csvCell } from '@/lib/audit-groups';
import { describeAudit } from '@/lib/audit-view';
import { actorOf, isWorkspaceAdmin } from '@/lib/pages-api';

export const dynamic = 'force-dynamic';

const querySchema = z.object({
  action: z.string().min(1).max(100).optional(),
  target: z.string().min(1).max(200).optional(),
  since: z.iso.datetime().optional(),
  until: z.iso.datetime().optional(),
  group: z.enum(['main', ...auditGroupNames]).optional(),
  actor_type: z.enum(['user', 'agent']).optional(),
  actor_id: z.string().min(1).max(200).optional(),
  before: z.uuid().optional(),
  format: z.enum(['json', 'csv']).default('json'),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

/** A CSV is read in steps of this many rows and stops at the second number. */
const CSV_STEP = 1000;
const CSV_ROWS = 100_000;

/** The rows as a CSV, newest first, sent while they are read. */
function csvOf(workspaceId: string, options: ListAuditOptions): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let before: string | undefined;
  let sent = 0;
  return new ReadableStream({
    start(controller) {
      // The mark tells a spreadsheet that the text is UTF-8.
      controller.enqueue(encoder.encode('\uFEFFtime,action,actor_type,actor_id,actor,target,subject,details\r\n'));
    },
    async pull(controller) {
      try {
        const rows = await listAuditEntries(workspaceId, { ...options, before, limit: CSV_STEP });
        const lines = await describeAudit(workspaceId, rows);
        for (const { row, actorName, subject } of lines) {
          const cells = [
            row.createdAt.toISOString(),
            row.action,
            row.actorType,
            row.actorId,
            actorName,
            row.target ?? '',
            subject ?? '',
            row.metadata ? JSON.stringify(row.metadata) : '',
          ];
          controller.enqueue(encoder.encode(`${cells.map(csvCell).join(',')}\r\n`));
        }
        sent += rows.length;
        before = rows.at(-1)?.id;
        if (rows.length < CSV_STEP || sent >= CSV_ROWS) controller.close();
      } catch (error) {
        controller.error(error);
      }
    },
  });
}

/**
 * The audit log of this workspace, newest first.
 *
 * It records both outcomes of every attempt, not only the ones that succeeded:
 * a claim that lost its race, a write refused for a stale hash and a
 * force-release all leave a row, which is what makes the log usable after an
 * incident rather than only during one.
 *
 * `group` narrows it to one kind of event, `main` being all of them but locks and
 * single requests. `before` continues after the row with that id. `format=csv`
 * gives every matching row, up to 100 000, and is itself recorded.
 *
 * Readable by a workspace administrator, or by a token holding `audit:read`
 * and no space restriction — an editor account cannot read who did what across
 * the whole workspace, and neither can a token limited to some spaces.
 */
export async function GET(request: Request) {
  const auth = await authenticateRequest(request);
  if (!auth.ok) return auth.response;

  const scopeError = requireScopes(auth.identity, ['audit:read']);
  if (scopeError) return scopeError;

  if (auth.identity.type === 'user' && !isWorkspaceAdmin(auth.identity)) {
    return apiError(403, 'forbidden', 'Only a workspace administrator can read the audit log');
  }

  // The log is workspace-wide: its rows name pages, paths and claims in every
  // space. A token limited to some spaces would read about the others through
  // it, so it cannot read the log at all, whatever its scopes.
  if (auth.identity.spaceIds !== null) {
    return apiError(
      403,
      'forbidden',
      'The audit log covers every space; a token limited to some spaces cannot read it',
    );
  }

  const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return validationError(parsed.error);

  const mismatch = requireWorkspace(auth.identity, auth.identity.workspaceId);
  if (mismatch) return mismatch;

  const query = parsed.data;
  const filters: ListAuditOptions = {
    action: query.action,
    target: query.target,
    since: query.since ? new Date(query.since) : undefined,
    until: query.until ? new Date(query.until) : undefined,
    group: query.group,
    actorType: query.actor_type,
    actor: query.actor_id ? { type: query.actor_type ?? 'user', id: query.actor_id } : undefined,
  };

  try {
    if (query.format === 'csv') {
      const actor = actorOf(auth.identity);
      await recordAudit({
        workspaceId: auth.identity.workspaceId,
        actorType: actor.type,
        actorId: actor.id,
        action: 'audit.exported',
        metadata: { group: query.group ?? null, since: query.since ?? null, until: query.until ?? null },
      });
      return new Response(csvOf(auth.identity.workspaceId, filters), {
        headers: {
          ...auth.headers,
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="audit-${new Date().toISOString().slice(0, 10)}.csv"`,
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    const entries = await listAuditEntries(auth.identity.workspaceId, { ...filters, before: query.before, limit: query.limit });

    return apiJson(
      {
        entries: entries.map((entry) => ({
          id: entry.id,
          action: entry.action,
          target: entry.target,
          actor: { type: entry.actorType, id: entry.actorId },
          metadata: entry.metadata ?? {},
          created_at: entry.createdAt.toISOString(),
        })),
      },
      auth.headers ?? {},
    );
  } catch (error) {
    return serviceErrorResponse(error);
  }
}
