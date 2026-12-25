import 'server-only';

import { and, eq, isNull } from 'drizzle-orm';
import { pages, spaces } from '@clewwiki/db';

import { getDatabase } from '../db';
import { listOwnFiles, listPageFiles, openFileVersion } from '../files/service';
import type { FileVersionRecord } from '../files/service';
import { filesEnabled } from '../files/store';
import { getImageData, listSpaceImages } from '../images/service';
import { PageServiceError } from '../pages/errors';
import { listPages } from '../pages/service';
import type { OrganizationExportInput, SpaceExportInput } from './export';

/** Upper bound on pages of one space in an archive. A larger space is refused, never truncated. */
const MAX_EXPORT_PAGES = 10_000;

/** What an archive of a space is made of, read for `exportSpace`. */
export async function readSpaceForExport(
  workspaceId: string,
  spaceId: string,
  withFiles: boolean,
): Promise<Pick<SpaceExportInput, 'pages' | 'images' | 'openImage' | 'files'>> {
  const found = await listPages(workspaceId, {
    spaceId,
    // An export is the whole space; what is archived is in it.
    includeArchived: true,
    limit: MAX_EXPORT_PAGES + 1,
  });
  if (found.length > MAX_EXPORT_PAGES) {
    throw new PageServiceError('validation', 'This space has too many pages to export in one archive', {
      limit_pages: MAX_EXPORT_PAGES,
    });
  }
  return {
    pages: found,
    images: (ids) => listSpaceImages(workspaceId, spaceId, ids),
    openImage: (id) => getImageData(workspaceId, id),
    ...(withFiles
      ? {
          files: {
            ofPage: (pageId: string) => listPageFiles(workspaceId, pageId),
            own: () => listOwnFiles(workspaceId, spaceId),
            // With files switched off the bytes cannot be read; each file is
            // then listed as left out rather than failing the archive.
            open: (version: FileVersionRecord) =>
              filesEnabled() ? openFileVersion(workspaceId, version) : Promise.resolve(null),
          },
        }
      : {}),
  };
}

/** The spaces of an organization, archived ones too, and where every page of them is. */
export async function readOrganizationForExport(
  workspaceId: string,
  withFiles: boolean,
): Promise<Pick<OrganizationExportInput, 'spaces' | 'places' | 'load'>> {
  const db = getDatabase();
  const [all, places] = await Promise.all([
    db
      .select({ id: spaces.id, key: spaces.key, name: spaces.name })
      .from(spaces)
      .where(eq(spaces.workspaceId, workspaceId))
      .orderBy(spaces.key),
    db
      .select({ id: pages.id, spaceKey: spaces.key, path: pages.path })
      .from(pages)
      .innerJoin(spaces, eq(spaces.id, pages.spaceId))
      .where(and(eq(pages.workspaceId, workspaceId), isNull(pages.deletedAt))),
  ]);
  return { spaces: all, places, load: (space) => readSpaceForExport(workspaceId, space.id, withFiles) };
}
