import { toClaimResource } from '../claims/serialize';
import { getActiveClaimsForPage } from '../claims/service';
import { listUnreviewed } from '../reviews/service';
import { locateSections } from './section-edit';
import type { LocatedSection } from './section-edit';
import type { PageRecord } from './service';

/** What the page itself says of how far to rely on it, for whoever reads it in parts. */
export async function readTrust(page: PageRecord): Promise<Record<string, unknown>> {
  const [unreviewed, active] = await Promise.all([
    listUnreviewed(page.workspaceId, [page.id]),
    getActiveClaimsForPage(page.workspaceId, page.id),
  ]);
  return {
    unreviewed: unreviewed.has(page.id),
    updated_by: { type: page.updatedByType, id: page.updatedById },
    archived_at: page.archivedAt?.toISOString() ?? null,
    claims: active.map((claim) => toClaimResource(claim)),
  };
}

/** The page's headings, with what each section weighs: enough to choose which to read. */
export function toOutlineResource(page: PageRecord): Record<string, unknown> {
  return {
    page_id: page.id,
    title: page.title,
    content_hash: page.contentHash,
    version: page.version,
    bytes: Buffer.byteLength(page.body),
    sections: locateSections(page.body).map((section) => ({
      section: section.id,
      heading: section.heading,
      level: section.level,
      bytes: Buffer.byteLength(section.text),
    })),
  };
}

export function toSectionResource(page: PageRecord, section: LocatedSection): Record<string, unknown> {
  return {
    page_id: page.id,
    title: page.title,
    section: section.id,
    heading: section.heading,
    level: section.level,
    body: section.text,
    section_hash: section.hash,
    content_hash: page.contentHash,
    version: page.version,
    updated_at: page.updatedAt.toISOString(),
  };
}
