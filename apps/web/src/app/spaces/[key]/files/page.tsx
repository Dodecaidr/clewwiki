import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { Breadcrumbs } from '@/components/breadcrumbs';
import { buttonVariants } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/field';
import { checkFolder, FILE_TYPE_FILTERS, listSpaceFiles, listSpaceFolders } from '@/lib/files/service';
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
import { formatDateTime } from '@/lib/utils';

import { FileBrowser } from './file-browser';
import { NewFolder } from './new-folder';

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
  let folder: string | null = null;
  try {
    folder = one('folder') === undefined || onPages ? null : checkFolder(one('folder'));
  } catch {
    // Not a folder there could be: a mistyped address shows everything.
  }

  const [{ files, more }, folders] = await Promise.all([
    listSpaceFiles(session.workspace.id, space.id, {
      query: q,
      type,
      sort,
      attached: onPages ? true : undefined,
      folder: folder ?? undefined,
      limit: PAGE_SIZE,
      offset,
    }),
    listSpaceFolders(session.workspace.id, space.id),
  ]);

  const t = await getTranslations('files');
  const ts = await getTranslations('spaces');
  const format = await getFormatter();
  const canWrite = space.archivedAt === null && canWriteSpace(session, space.id);
  const canUpload = canWrite && filesEnabled() && !onPages;
  const view: FilesView = { folder: folder ?? undefined, pages: onPages, q, type, sort };
  const filtered = q !== '' || type !== undefined;
  const parts = folder ? folder.split('/') : [];
  const heading = onPages ? t('onPages') : folder === null ? t('title') : folder === '' ? t('noFolder') : (parts.at(-1) as string);
  const typeLabels: Record<FileTypeFilter, string> = {
    image: t('typeImage'),
    document: t('typeDocument'),
    archive: t('typeArchive'),
    other: t('typeOther'),
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <header className="grid gap-3 border-b border-border pb-5">
        <Breadcrumbs
          label={ts('breadcrumbLabel')}
          items={[
            { label: space.name, href: spaceHref(space.key) },
            { label: t('title'), href: spaceFilesHref(space.key) },
            ...parts.map((part, index) => ({
              label: part,
              href: spaceFilesHref(space.key, { folder: parts.slice(0, index + 1).join('/') }),
            })),
          ]}
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="min-w-0 text-2xl font-semibold tracking-tight break-words">{heading}</h1>
          {canUpload ? <NewFolder spaceKey={space.key} parent={folder ?? ''} /> : null}
        </div>
        {folder === null && !onPages ? <p className="max-w-2xl text-sm text-muted-foreground">{t('intro')}</p> : null}
      </header>

      <form method="get" className="flex flex-wrap items-end gap-2 text-sm">
        {folder !== null ? <input type="hidden" name="folder" value={folder} /> : null}
        {onPages ? <input type="hidden" name="in" value="pages" /> : null}
        <label className="grid min-w-48 flex-1 gap-1 max-sm:basis-full">
          <span className="text-xs text-muted-foreground">{t('findLabel')}</span>
          <Input type="search" name="q" defaultValue={q} maxLength={200} className="max-lg:h-11 max-lg:text-base" />
        </label>
        <label className="grid gap-1 max-sm:flex-1">
          <span className="text-xs text-muted-foreground">{t('typeLabel')}</span>
          <Select name="type" defaultValue={type ?? ''} className="max-lg:h-11">
            <option value="">{t('typeAny')}</option>
            {FILE_TYPE_FILTERS.map((entry) => (
              <option key={entry} value={entry}>
                {typeLabels[entry]}
              </option>
            ))}
          </Select>
        </label>
        <label className="grid gap-1 max-sm:flex-1">
          <span className="text-xs text-muted-foreground">{t('sortLabel')}</span>
          <Select name="sort" defaultValue={sort} className="max-lg:h-11">
            <option value="name">{t('sortName')}</option>
            <option value="updated">{t('sortUpdated')}</option>
            <option value="size">{t('sortSize')}</option>
          </Select>
        </label>
        <button type="submit" className={buttonVariants({ variant: 'outline', className: 'max-lg:h-11' })}>
          {t('find')}
        </button>
      </form>

      {canWrite && !filesEnabled() ? <p className="text-sm text-muted-foreground">{t('uploadsOff')}</p> : null}

      {files.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {filtered ? t('nothingFound') : folder ? t('emptyFolder') : onPages ? t('emptyPages') : canUpload ? t('emptySpace') : t('emptyReader')}{' '}
          {filtered ? (
            <Link href={spaceFilesHref(space.key, { folder: folder ?? undefined, pages: onPages })} className="text-foreground underline underline-offset-2">
              {t('resetFilters')}
            </Link>
          ) : null}
        </p>
      ) : null}
      <FileBrowser
        // Another folder is another list: nothing chosen or being uploaded there carries over.
        key={`${folder ?? '*'}:${onPages}`}
        spaceKey={space.key}
        folder={folder}
        folders={folders.map((entry) => entry.folder).filter((entry) => entry !== '')}
        canUpload={canUpload}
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
                label: file.folder === '' ? t('noFolder') : file.folder,
                href: spaceFilesHref(space.key, { folder: file.folder }),
              },
          version: file.latestVersion,
          size: readableSize(file.latest.byteSize, format, t),
          updated: formatDateTime(format, file.updatedAt) ?? '—',
          by: file.latest.createdByLabel,
        }))}
      />
      {offset > 0 || more ? (
        <nav aria-label={t('pagesLabel')} className="flex gap-2">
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
