import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { buttonVariants } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/field';
import { FolderMenu, NewFolder } from '@/components/files/folders';
import { listSpaceFolders } from '@/lib/files/folders';
import { FILE_TYPE_FILTERS, listSpaceFiles } from '@/lib/files/service';
import type { FileTypeFilter } from '@/lib/files/service';
import { readableSize } from '@/lib/files/size';
import { filesEnabled } from '@/lib/files/store';
import { fileAddress } from '@/lib/files/urls';
import { loginHref } from '@/lib/login-href';
import { canWriteSpace, mayDelete } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';
import { spaceFileHref, spaceFilesHref, spaceHref, spacePageHref } from '@/lib/spaces/urls';
import type { FilesView } from '@/lib/spaces/urls';
import { findSpaceByKey } from '@/lib/spaces/visibility';
import { getWhen } from '@/lib/when';

import { FileBrowser } from './file-browser';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 100;
const SORTS = ['name', 'updated', 'size'] as const;

type Props = {
  params: Promise<{ key: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('files'))('title') };
}

export default async function SpaceFilesPage({ params, searchParams }: Props) {
  const session = await getSessionContext();
  if (!session) redirect(await loginHref());
  const space = await findSpaceByKey(session, (await params).key);
  if (!space) notFound();

  const raw = await searchParams;
  const one = (name: string) => (typeof raw[name] === 'string' ? raw[name] : undefined);
  const q = one('q')?.trim().slice(0, 200) ?? '';
  const type = FILE_TYPE_FILTERS.find((entry) => entry === one('type'));
  const sort = SORTS.find((entry) => entry === one('sort')) ?? 'name';
  const onPages = one('in') === 'pages';
  const offset = /^\d{1,6}$/.test(one('offset') ?? '') ? Number(one('offset')) : 0;
  const all = one('in') === 'all';
  const filtered = q !== '' || type !== undefined;

  const folders = await listSpaceFolders(session.workspace.id, space.id);
  const asked = onPages || all ? '' : (one('folder') ?? '').toLowerCase();
  const found = folders.find((entry) => entry.folder.toLowerCase() === asked);
  const missing = asked !== '' && found === undefined;
  /** The open folder, `null` in the two flat lists. */
  const folder = onPages || all ? null : (found?.folder ?? '');
  const below = folder ? `${folder.toLowerCase()}/` : '';
  const inside = folders.filter((entry) => entry.folder !== '' && entry.folder.toLowerCase().startsWith(below));
  // Browsing shows what is right here; a search goes all the way down.
  const shownFolders =
    folder === null || missing || offset > 0 || type !== undefined
      ? []
      : inside.filter((entry) =>
          q === ''
            ? !entry.folder.slice(below.length).includes('/')
            : (entry.folder.split('/').at(-1) as string).toLowerCase().includes(q.normalize('NFC').toLowerCase()),
        );

  const { files, more } = missing
    ? { files: [], more: false }
    : await listSpaceFiles(session.workspace.id, space.id, {
      query: q,
      type,
      sort,
      attached: onPages ? true : undefined,
      // A search from the top looks everywhere, on pages too.
      folder: folder === null || (folder === '' && filtered) ? undefined : folder,
      below: filtered,
      limit: PAGE_SIZE,
      offset,
    });

  const t = await getTranslations('files');
  const ts = await getTranslations('spaces');
  const format = await getFormatter();
  const when = await getWhen();
  const canWrite = space.archivedAt === null && canWriteSpace(session, space.id);
  const canUpload = canWrite && filesEnabled() && !onPages;
  const place: FilesView = { folder: folder ?? undefined, pages: onPages, all };
  const view: FilesView = { ...place, q, type, sort };
  const paths = folders.map((entry) => entry.folder).filter((entry) => entry !== '');
  const empty = files.length === 0 && shownFolders.length === 0;
  const parts = folder ? folder.split('/') : [];
  const heading = onPages ? t('onPages') : all ? t('all') : (parts.at(-1) ?? t('title'));
  const typeLabels: Record<FileTypeFilter, string> = {
    image: t('typeImage'),
    document: t('typeDocument'),
    archive: t('typeArchive'),
    other: t('typeOther'),
  };

  return (
    <div>
      <FileBrowser
        // Another folder is another list: nothing chosen or being uploaded there carries over.
        key={`${folder ?? '*'}:${onPages}`}
        showPlace={folder === null || filtered}
        subfolders={shownFolders.map((entry) => ({
          path: entry.folder,
          href: spaceFilesHref(space.key, { folder: entry.folder }),
          files: entry.total,
          folders: folders.filter((other) => other.folder.toLowerCase().startsWith(`${entry.folder.toLowerCase()}/`)).length,
        }))}
        spaceKey={space.key}
        folder={folder}
        folders={paths}
        canUpload={canUpload && !missing}
        canWrite={canWrite}
        canDelete={canWrite && mayDelete(session)}
        rows={files.map((file) => ({
          id: file.id,
          name: file.name,
          href: spaceFileHref(space.key, file.id),
          download: fileAddress(file),
          place: file.page
            ? { label: t('placePage', { title: file.page.title }), href: spacePageHref(space.key, file.page.id) }
            : {
                label: file.folder === '' ? t('top') : file.folder,
                href: spaceFilesHref(space.key, { folder: file.folder }),
              },
          version: file.latestVersion,
          size: readableSize(file.latest.byteSize, format, t),
          kind: /\.([a-z0-9]{1,8})$/i.exec(file.name)?.[1]?.toUpperCase() ?? '',
          updated: when(file.updatedAt, { dayOnly: true }),
          by: { type: file.latest.createdByType, name: file.latest.createdByLabel },
        }))}
        head={{
          title: heading,
          lead: all ? t('allIntro') : undefined,
          crumbsLabel: ts('breadcrumbLabel'),
          crumbs: [
            { label: space.name, href: spaceHref(space.key) },
            ...(heading === t('title') ? [] : [{ label: t('title'), href: spaceFilesHref(space.key) }]),
            ...parts.slice(0, -1).map((part, index) => ({
              label: part,
              href: spaceFilesHref(space.key, { folder: parts.slice(0, index + 1).join('/') }),
            })),
            { label: heading },
          ],
        }}
        actions={
          canWrite && folder !== null && !missing ? (
            <>
              <NewFolder spaceKey={space.key} parent={folder} />
              {folder ? (
                <FolderMenu
                  spaceKey={space.key}
                  path={folder}
                  files={found?.total ?? 0}
                  folders={paths}
                  canDelete={mayDelete(session)}
                  open
                />
              ) : null}
            </>
          ) : null
        }
      >
      <form method="get" className="mb-6 flex flex-wrap items-end gap-3 text-sm max-sm:grid max-sm:grid-cols-2">
        {folder ? <input type="hidden" name="folder" value={folder} /> : null}
        {folder === null ? <input type="hidden" name="in" value={onPages ? 'pages' : 'all'} /> : null}
        <label className="grid min-w-40 flex-1 gap-1 max-sm:col-span-2 max-sm:min-w-0">
          <span className="font-semibold">{folder ? t('findIn', { name: parts.at(-1) as string }) : t('findLabel')}</span>
          <Input type="search" name="q" defaultValue={q} maxLength={200} />
        </label>
        <label className="grid gap-1 max-sm:min-w-0">
          <span className="font-semibold">{t('typeLabel')}</span>
          <Select name="type" defaultValue={type ?? ''}>
            <option value="">{t('typeAny')}</option>
            {FILE_TYPE_FILTERS.map((entry) => (
              <option key={entry} value={entry}>
                {typeLabels[entry]}
              </option>
            ))}
          </Select>
        </label>
        <label className="grid gap-1 max-sm:min-w-0">
          <span className="font-semibold">{t('sortLabel')}</span>
          <Select name="sort" defaultValue={sort}>
            <option value="name">{t('sortName')}</option>
            <option value="updated">{t('sortUpdated')}</option>
            <option value="size">{t('sortSize')}</option>
          </Select>
        </label>
        <button type="submit" className={buttonVariants({ variant: 'outline', className: 'max-sm:col-span-2' })}>
          {t('find')}
        </button>
      </form>

      {canWrite && !filesEnabled() ? <p className="mb-6 text-sm text-muted-foreground">{t('uploadsOff')}</p> : null}

      {missing ? (
        <p role="alert" className="mb-6">
          {t('folderMissing')}{' '}
          <Link href={spaceFilesHref(space.key)} className="tlink">
            {t('openTop')}
          </Link>
        </p>
      ) : filtered ? (
        <p className="mb-6 text-sm text-muted-foreground">
          {empty ? t('nothingFound') : null}{' '}
          {folder ? (
            <>
              {t('searchedIn', { name: parts.at(-1) as string })}{' '}
              <Link href={spaceFilesHref(space.key, { q, type, sort })} className="text-foreground tlink">
                {t('searchEverywhere')}
              </Link>{' '}
            </>
          ) : null}
          <Link href={spaceFilesHref(space.key, place)} className="text-foreground tlink">
            {t('resetFilters')}
          </Link>
        </p>
      ) : empty ? (
        <p className="mb-6 text-sm text-muted-foreground">
          {folder ? t('emptyFolder') : onPages ? t('emptyPages') : canUpload ? t('emptySpace') : t('emptyReader')}
        </p>
      ) : null}
      </FileBrowser>
      {offset > 0 || more ? (
        <nav aria-label={t('pagesLabel')} className="mt-6 flex gap-2">
          {offset > 0 ? (
            <Link
              href={spaceFilesHref(space.key, { ...view, offset: Math.max(0, offset - PAGE_SIZE) })}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              {t('previous')}
            </Link>
          ) : null}
          {more ? (
            <Link
              href={spaceFilesHref(space.key, { ...view, offset: offset + PAGE_SIZE })}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              {t('next')}
            </Link>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
