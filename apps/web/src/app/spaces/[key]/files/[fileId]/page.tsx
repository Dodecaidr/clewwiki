import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { Breadcrumbs } from '@/components/breadcrumbs';
import { CopyItem } from '@/components/copy-item';
import { EditFile, NewVersion, RestoreVersion, TrashFile } from '@/components/files/file-actions';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardBody, CardHeader, CardTitle } from '@/components/ui/card';
import { listSpaceFolders } from '@/lib/files/folders';
import { getFileAccess, listFileUses, listFileVersions } from '@/lib/files/service';
import { readableSize } from '@/lib/files/size';
import { filesEnabled } from '@/lib/files/store';
import { fileAddress, fileHref, fileVersionHref } from '@/lib/files/urls';
import { loginHref } from '@/lib/login-href';
import { getPageTree } from '@/lib/pages/service';
import { canWriteSpace, mayDelete } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';
import { flattenTree } from '@/lib/spaces/tree';
import { spaceFileHref, spaceFilesHref, spaceHref, spacePageHref } from '@/lib/spaces/urls';
import { findPage, findSpaceById } from '@/lib/spaces/visibility';
import { cn, formatDateTime } from '@/lib/utils';
import { assertSameWorkspace } from '@/lib/workspace';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ key: string; fileId: string }> };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Shown as a picture. An SVG is a document that can run code, so it is not. */
const PREVIEW = /^image\/(png|jpeg|gif|webp|avif)$/;
const PREVIEW_MAX_BYTES = 10 * 1024 * 1024;

async function load(fileId: string) {
  const session = await getSessionContext();
  if (!session || !UUID_PATTERN.test(fileId)) return null;
  const file = await getFileAccess(session.workspace.id, fileId);
  if (!file) return null;
  assertSameWorkspace(session.workspace.id, file.workspaceId);
  const space = await findSpaceById(session, file.spaceId);
  return space ? { session, file, space } : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await load((await params).fileId))?.file.name ?? 'clewwiki' };
}

export default async function SpaceFilePage({ params }: Props) {
  if (!(await getSessionContext())) redirect(await loginHref());
  const { key, fileId } = await params;
  const loaded = await load(fileId);
  if (!loaded) notFound();
  const { session, file, space } = loaded;
  if (key !== space.key) redirect(spaceFileHref(space.key, file.id));

  const [versions, uses, folders, page, tree] = await Promise.all([
    listFileVersions(session.workspace.id, file.id),
    listFileUses(session.workspace.id, file),
    listSpaceFolders(session.workspace.id, space.id),
    file.pageId === null ? Promise.resolve(null) : findPage(session, file.pageId),
    getPageTree(session.workspace.id, space.id),
  ]);
  const visibleUses = uses.filter((use) => session.spaceIds === null || session.spaceIds.includes(use.spaceId));

  const t = await getTranslations('files');
  const tf = await getTranslations('pageFiles');
  const ts = await getTranslations('spaces');
  const format = await getFormatter();
  const canWrite = space.archivedAt === null && page?.archivedAt == null && canWriteSpace(session, space.id);
  const address = fileAddress(file);
  const upload =
    file.pageId === null
      ? `/api/v1/spaces/${space.key}/files/${encodeURIComponent(file.name)}?folder=${encodeURIComponent(file.folder)}`
      : fileHref(file.pageId, file.name);
  const back = file.pageId === null ? spaceFilesHref(space.key, { folder: file.folder }) : spaceFilesHref(space.key, { pages: true });

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <header className="grid gap-3 border-b border-border pb-5">
        <Breadcrumbs
          label={ts('breadcrumbLabel')}
          items={[
            { label: space.name, href: spaceHref(space.key) },
            { label: t('title'), href: spaceFilesHref(space.key) },
            ...(page
              ? [{ label: page.title, href: spacePageHref(space.key, page.id) }]
              : file.folder
                  .split('/')
                  .filter((part) => part !== '')
                  .map((part, index, parts) => ({
                    label: part,
                    href: spaceFilesHref(space.key, { folder: parts.slice(0, index + 1).join('/') }),
                  }))),
            { label: file.name },
          ]}
        />
        <h1 className="text-2xl font-semibold tracking-tight break-all">{file.name}</h1>
        <p className="text-sm text-muted-foreground">
          {`v${file.latestVersion} · ${tf('caption', {
            size: readableSize(file.latest.byteSize, format, t),
            who: file.latest.createdByLabel,
            date: formatDateTime(format, file.latest.createdAt) ?? '—',
          })}`}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <a href={address} download className={buttonVariants({ size: 'sm', className: 'max-lg:h-11' })}>
            {t('download')}
          </a>
          <span className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'px-1 max-lg:h-11')}>
            <CopyItem label={tf('copyLink')} value={address} link />
          </span>
          {canWrite && mayDelete(session) ? <TrashFile fileId={file.id} name={file.name} backHref={back} /> : null}
        </div>
      </header>

      {PREVIEW.test(file.latest.contentType) && file.latest.byteSize <= PREVIEW_MAX_BYTES ? (
        // Uploaded bytes from this very instance: nothing for an optimiser to fetch.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={fileVersionHref(file.id, file.latestVersion)}
          alt={file.name}
          className="max-h-96 w-auto max-w-full justify-self-start rounded-(--radius-base) border border-border"
        />
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{`${tf('history')} (${versions.length})`}</CardTitle>
        </CardHeader>
        <CardBody className="grid gap-5">
          <ol className="grid gap-3 text-sm">
            {versions.map((version) => (
              <li key={version.version} className="grid gap-0.5">
                <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <a
                    href={fileVersionHref(file.id, version.version)}
                    download
                    className="inline-flex min-h-6 items-center font-mono text-xs underline underline-offset-2 max-lg:min-h-11"
                  >
                    {`v${version.version}`}
                  </a>
                  <span className="text-xs text-muted-foreground">
                    {tf('caption', {
                      size: readableSize(version.byteSize, format, t),
                      who: version.createdByLabel,
                      date: formatDateTime(format, version.createdAt) ?? '—',
                    })}
                  </span>
                  {version.restoredFrom !== null ? (
                    <span className="text-xs text-muted-foreground">{tf('restoredFrom', { version: String(version.restoredFrom) })}</span>
                  ) : null}
                  {canWrite && filesEnabled() && version.version !== file.latestVersion ? (
                    <RestoreVersion fileId={file.id} version={version.version} />
                  ) : null}
                </span>
                {version.note ? <span>{version.note}</span> : null}
              </li>
            ))}
          </ol>
          {canWrite && filesEnabled() ? (
            <div className="border-t border-border pt-4">
              <NewVersion address={upload} />
            </div>
          ) : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('usesHeading')}</CardTitle>
        </CardHeader>
        <CardBody className="text-sm">
          {visibleUses.length === 0 ? (
            <p className="text-muted-foreground">{t('usesNone')}</p>
          ) : (
            <ul className="grid gap-1.5">
              {visibleUses.map((use) => (
                <li key={use.id}>
                  <Link href={`/pages/${use.id}`} className="underline underline-offset-2">
                    {use.title}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      {canWrite ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('editHeading')}</CardTitle>
          </CardHeader>
          <CardBody>
            <EditFile
              fileId={file.id}
              name={file.name}
              folder={file.folder}
              pageId={file.pageId}
              folders={folders.map((entry) => entry.folder).filter((entry) => entry !== '')}
              pages={flattenTree(tree)}
              linked={file.pageId !== null && uses.length > 0}
            />
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
