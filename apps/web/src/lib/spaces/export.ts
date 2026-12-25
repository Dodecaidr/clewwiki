import { PageServiceError } from '../pages/errors';
import { exportPageMarkdown } from '../pages/export';
import { pathSegments } from '../pages/paths';
import type { PageRecord } from '../pages/service';
import { boundedText } from '../bounded';
import { fileAddress } from '../files/urls';
import { IMAGE_EXTENSIONS, imageHref, referencedImageIds } from '../images/detect';
import type { ImageRecord } from '../images/service';
import type { FileRecord, FileVersionRecord } from '../files/service';
import { linkWithinArchive } from './archive-links';
import type { ArchiveTargets } from './archive-links';
import { createZipStream, ZipBudget } from './zip-stream';
import type { StreamedZipEntry } from './zip-stream';

/**
 * Space export: every live page of a space as Markdown, in a ZIP archive whose
 * folders mirror the page tree.
 *
 * A page at `/backend/auth` in space `API` becomes `API/backend/auth.md`, and
 * its parent `/backend` becomes `API/backend.md` next to the `backend/` folder
 * holding its children — so a page with children and the folder of those
 * children never collide, and unpacking the archive gives the tree back. Each
 * file is the Markdown the single-page export produces, front matter included,
 * with links to what is in the archive made relative. Path segments are already restricted to `[a-z0-9-]`, so nothing in
 * a page path can escape the archive's folder.
 */

/** Bodies are held in memory while the archive is built; this bounds that. */
export const MAX_SPACE_EXPORT_BYTES = 64 * 1024 * 1024;

export function spaceExportEntryName(spaceKey: string, pagePath: string): string {
  const segments = pathSegments(pagePath);
  if (segments.length === 0) throw new PageServiceError('validation', 'A page has an empty path');
  return `${spaceKey}/${segments.join('/')}.md`;
}

export interface ExportedSpaceStream {
  filename: string;
  contentType: string;
  body: ReadableStream<Uint8Array>;
}

/** Where the images of a space's pages go in its archive. No page can be called `_images`. */
const imageEntryName = (spaceKey: string, image: SpaceImage): string =>
  `${spaceKey}/_images/${image.id}.${IMAGE_EXTENSIONS[image.contentType]}`;

export type SpaceImage = Pick<ImageRecord, 'id' | 'contentType' | 'byteSize' | 'createdAt'>;

export interface SpaceExportInput {
  space: { key: string };
  pages: readonly PageRecord[];
  /** The address of this instance: links written with it are its own too. */
  origin?: string;
  /** Where pages are in the archive, when it holds more than this space. */
  elsewhere?: ReadonlyMap<string, string>;
  /** The images these ids name, of those that belong to a page of this space. */
  images: (ids: string[]) => Promise<SpaceImage[]>;
  openImage: (id: string) => Promise<Uint8Array | null>;
  /** Left out, the archive holds pages and images only. */
  files?: {
    ofPage: (pageId: string) => Promise<FileRecord[]>;
    /** The files of the space itself, in its folders. */
    own: () => Promise<FileRecord[]>;
    open: (version: FileVersionRecord) => Promise<ReadableStream<Uint8Array> | null>;
  };
}

/**
 * The archive: pages as Markdown, the images they show under `KEY/_images/`
 * and, when asked for, the latest version of every file beside its page
 * (`API/backend/auth.files/spec.pdf`). Images and files are streamed into the
 * archive as it is sent, so nothing but the text is held.
 *
 * Links between the pages, and to the images and files in the archive, are
 * written as relative ones: the archive reads offline and in a repository. A
 * link to anything else in this wiki is written with the address of the wiki.
 *
 * What would take the archive past what the classic ZIP format holds is left
 * out, and so is what is missing from the store; neither silently.
 * `KEY/_files.json`, the last entry, lists every file with the version,
 * checksum and address it was taken from, and everything left out, with the
 * reason. An archive without files has it only when something was left out.
 */
export async function exportSpace(input: SpaceExportInput): Promise<ExportedSpaceStream> {
  const missing = new Set<string>();
  const entries = await spaceEntries(input, new ZipBudget(), missing);
  return {
    filename: `${input.space.key}${input.files ? '-with-files' : ''}.zip`,
    contentType: 'application/zip',
    body: createZipStream(entries(), (name) => missing.add(name)),
  };
}

export interface OrganizationExportInput {
  slug: string;
  origin?: string;
  spaces: ReadonlyArray<{ id: string; key: string; name: string }>;
  /** Where every page of every space is: a link from one space to another holds in the archive too. */
  places: ReadonlyArray<{ id: string; spaceKey: string; path: string }>;
  /** Read one space at a time, while the archive is being sent. */
  load: (space: { id: string; key: string }) => Promise<Omit<SpaceExportInput, 'space' | 'origin' | 'elsewhere'>>;
}

/**
 * Every space of an organization in one archive, each in the folder it would
 * have in an archive of its own. A space that cannot be put in costs that space
 * and not the archive: `_export.json`, the last entry, says which are in it and
 * which are not, and why.
 */
export function exportOrganization(input: OrganizationExportInput): ExportedSpaceStream {
  const missing = new Set<string>();
  const budget = new ZipBudget();
  const elsewhere = new Map(input.places.map((page) => [page.id, spaceExportEntryName(page.spaceKey, page.path)]));

  async function* entries(): AsyncGenerator<StreamedZipEntry> {
    const included: Array<Record<string, unknown>> = [];
    const left: Array<Record<string, unknown>> = [];
    for (const space of input.spaces) {
      const named = { key: space.key, name: space.name };
      let entriesOf: () => AsyncGenerator<StreamedZipEntry>;
      try {
        const loaded = await input.load(space);
        entriesOf = await spaceEntries({ ...loaded, space, elsewhere, ...(input.origin ? { origin: input.origin } : {}) }, budget, missing);
        included.push({ ...named, pages: loaded.pages.length });
      } catch (error) {
        const known = error instanceof PageServiceError;
        if (!known) console.error('[export] a space could not be read', error);
        left.push({ ...named, reason: known ? error.message : 'the space could not be read' });
        continue;
      }
      yield* entriesOf();
    }
    const list = { organization: input.slug, exported_at: new Date().toISOString(), spaces: included, left_out: left };
    yield {
      name: '_export.json',
      data: new TextEncoder().encode(`${JSON.stringify(list, null, 2)}\n`),
      modifiedAt: new Date(),
    };
  }

  return {
    filename: `${input.slug}.zip`,
    contentType: 'application/zip',
    body: createZipStream(entries(), (name) => missing.add(name)),
  };
}

/** What goes into the archive for one space. Refuses before the first entry or not at all. */
async function spaceEntries(
  input: SpaceExportInput,
  budget: ZipBudget,
  missing: Set<string>,
): Promise<() => AsyncGenerator<StreamedZipEntry>> {
  const { space } = input;
  const encoder = new TextEncoder();
  const included: Array<Record<string, unknown>> = [];
  const left: Array<Record<string, unknown>> = [];

  // The pages are rendered before anything is sent, so a space too large to
  // export is a refusal and not an archive that breaks off half-way.
  const sorted = [...input.pages].sort((a, b) => a.path.localeCompare(b.path));
  const total = sorted.reduce((sum, page) => sum + Buffer.byteLength(page.body), 0);
  if (total > MAX_SPACE_EXPORT_BYTES) {
    throw new PageServiceError('validation', 'This space is too large to export in one archive', {
      limit_bytes: MAX_SPACE_EXPORT_BYTES,
    });
  }

  const wanted = [...new Set(sorted.flatMap((page) => referencedImageIds(page.body)))];
  const images = wanted.length === 0 ? [] : await input.images(wanted);
  const targets: ArchiveTargets = {
    pages: input.elsewhere ?? new Map(sorted.map((page) => [page.id, spaceExportEntryName(space.key, page.path)])),
    images: new Map(images.map((image) => [image.id, imageEntryName(space.key, image)])),
    files: new Map(),
  };
  for (const id of wanted) {
    if (!targets.images.has(id)) left.push({ url: imageHref(id), reason: 'the image is not one of this space' });
  }

  const homes = [
    ...sorted.map((page) => ({
      page_path: page.path as string | null,
      folder: spaceExportEntryName(space.key, page.path).replace(/\.md$/, '.files'),
      list: () => input.files!.ofPage(page.id),
    })),
    // No page can be called `_files`: a path has no underscore in front.
    { page_path: null, folder: `${space.key}/_files`, list: () => input.files!.own() },
  ];
  const found: Array<{ page_path: string | null; name: string; file: FileRecord }> = [];
  for (const home of input.files ? homes : []) {
    try {
      for (const file of await home.list()) {
        const name = [home.folder, file.folder, file.name].filter((part) => part !== '').join('/');
        found.push({ page_path: home.page_path, name, file });
        targets.files.set(fileAddress(file), name);
        targets.files.set(`/api/v1/files/${file.id}/content`, name);
      }
    } catch {
      left.push({ page_path: home.page_path, reason: 'the files here could not be listed' });
    }
  }

  const pageEntries: StreamedZipEntry[] = sorted.map((page) => {
    const name = spaceExportEntryName(space.key, page.path);
    const body = boundedText('links', page.body, () => linkWithinArchive(page.body, name, targets, input.origin)) ?? page.body;
    const data = encoder.encode(exportPageMarkdown({ ...page, body }, space).body);
    if (!budget.fits(name, data.length, 1024 * 1024)) {
      throw new PageServiceError('validation', 'This space does not fit into one archive');
    }
    budget.take(name, data.length);
    return { name, data, modifiedAt: page.updatedAt };
  });

  async function* entries(): AsyncGenerator<StreamedZipEntry> {
    yield* pageEntries;
    // Room is kept for the list itself, which is written last and grows by a
    // few hundred bytes with everything in it.
    const fits = (name: string, size: number): boolean =>
      budget.fits(name, size, 1024 * 1024 + 512 * (included.length + left.length + 1));
    const tooLarge = 'the archive would pass the 4 GiB a ZIP file holds';

    for (const image of images) {
      const name = imageEntryName(space.key, image);
      if (!fits(name, image.byteSize)) {
        left.push({ path: name, url: imageHref(image.id), reason: tooLarge });
        continue;
      }
      budget.take(name, image.byteSize);
      yield {
        name,
        size: image.byteSize,
        modifiedAt: image.createdAt,
        open: async () => {
          const data = await input.openImage(image.id).catch(() => null);
          return data ? new Response(Buffer.from(data)).body : null;
        },
      };
    }
    for (const { page_path, name, file } of found) {
      const record = {
        path: name,
        page_path,
        name: file.name,
        version: file.latestVersion,
        bytes: file.latest.byteSize,
        sha256: file.latest.sha256,
        url: fileAddress(file),
      };
      if (!fits(name, file.latest.byteSize)) {
        left.push({ ...record, reason: tooLarge });
        continue;
      }
      budget.take(name, file.latest.byteSize);
      included.push(record);
      // A store that fails to open a file costs that file, not the archive:
      // the answer is already on its way, and a ZIP cut off has no directory.
      yield {
        name,
        size: file.latest.byteSize,
        modifiedAt: file.updatedAt,
        open: () => input.files!.open(file.latest).catch(() => null),
      };
    }
    const kept = included.filter((entry) => !missing.has(String(entry['path'])));
    const lost: Array<Record<string, unknown>> = included
      .filter((entry) => missing.has(String(entry['path'])))
      .map((entry) => ({ ...entry, reason: 'the bytes of this version could not be read from the file store' }));
    for (const image of images) {
      const name = imageEntryName(space.key, image);
      if (missing.has(name)) lost.push({ path: name, url: imageHref(image.id), reason: 'the image could not be read' });
    }
    if (!input.files && left.length + lost.length === 0) return;
    yield {
      name: `${space.key}/_files.json`,
      data: encoder.encode(`${JSON.stringify({ files: kept, left_out: [...left, ...lost] }, null, 2)}\n`),
      modifiedAt: new Date(),
    };
  }

  return entries;
}
