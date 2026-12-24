import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { databaseUrl, prepareTestDatabase } from './helpers/database';

const probe = await prepareTestDatabase();
if (!probe.reachable) console.warn(`[integration] skipping status suite: ${probe.reason}`);
process.env.DATABASE_URL = databaseUrl;

describe.skipIf(!probe.reachable)('server status', () => {
  it('counts what each organization keeps', async () => {
    const schema = await import('@clewwiki/db');
    const { eq } = await import('drizzle-orm');
    const { isNearlyFull, readServerStatus } = await import('@/lib/status');
    const db = schema.getDatabase();
    const tag = `status-${randomUUID().slice(0, 8)}`;
    const [workspace] = await db.insert(schema.workspaces).values({ name: tag, slug: tag }).returning({ id: schema.workspaces.id });
    try {
      await db.insert(schema.fileBlobs).values([
        { workspaceId: workspace!.id, sha256: 'a'.repeat(64), byteSize: 3_000 },
        { workspaceId: workspace!.id, sha256: 'b'.repeat(64), byteSize: 4_000 },
      ]);
      const status = await readServerStatus();
      expect(status.version).toMatch(/^\d+\.\d+\.\d+/);
      expect(status.database.bytes).toBeGreaterThan(0);
      expect(status.organizations.find((org) => org.id === workspace!.id)).toMatchObject({ name: tag, pages: 0, images: 0, files: 7_000 });
      expect([isNearlyFull(89, 100), isNearlyFull(90, 100), isNearlyFull(5, 0)]).toEqual([false, true, false]);
    } finally {
      await db.delete(schema.workspaces).where(eq(schema.workspaces.id, workspace!.id));
    }
  });
});
