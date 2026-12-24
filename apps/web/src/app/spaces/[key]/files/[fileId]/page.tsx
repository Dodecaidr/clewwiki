import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { PageHead } from '@/components/page-head';
import { CopyItem } from '@/components/copy-item';
import { EditFile, NewVersion, RestoreVersion, TrashFile } from '@/components/files/file-actions';
import { buttonVariants } from '@/components/ui/button';
import { Section } from '@/components/ui/section';
import { Who } from '@/components/who';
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
import { getWhen } from '@/lib/when';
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
  const when = await getWhen();
  const canWrite = space.archivedAt === null && page?.archivedAt == null && canWriteSpace(session, space.id);
  const address = fileAddress(file);
  const upload =
    file.pageId === null
      ? `/api/v1/spaces/${space.key}/files/${encodeURIComponent(file.name)}?folder=${encodeURIComponent(file.folder)}`
      : fileHref(file.pageId, file.name);
  const back = file.pageId === null ? spaceFilesHref(space.key, { folder: file.folder }) : spaceFilesHref(space.key, { pages: true });

  return (
    <div>
      <PageHead
        title={file.name}
        size={[...file.name].length <= 20 ? 'h1m' : 'h1s'}
        crumbsLabel={ts('breadcrumbLabel')}
        crumbs={[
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
        stacked
        actions={
          <>
            <a href={address} download className={buttonVariants({ size: 'sm' })}>
              {t('download')}
            </a>
            <CopyItem label={tf('copyLink')} value={address} link button />
            {canWrite && mayDelete(session) ? <TrashFile fileId={file.id} name={file.name} backHref={back} /> : null}
          </>
        }
      >
        <p className="mt-4 text-muted-foreground">
          v{file.latestVersion}, {readableSize(file.latest.byteSize, format, t)}, {file.latest.createdByLabel}, {when(file.latest.createdAt)}
        </p>
      </PageHead>

      {PREVIEW.test(file.latest.contentType) && file.latest.byteSize <= PREVIEW_MAX_BYTES ? (
        // Uploaded bytes from this very instance: nothing for an optimiser to fetch.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={fileVersionHref(file.id, file.latestVersion)}
          alt={file.name}
          className="mb-8 max-h-96 w-auto max-w-full border border-border"
        />
      ) : null}

      <Section title={`${tf('history')}: ${versions.length}`}>
        <ol className="rows">
          {versions.map((version) => (
            <li key={version.version} className="row">
              <div className="grid min-w-0 gap-1">
                <a href={fileVersionHref(file.id, version.version)} download className="row-title justify-self-start hover:underline">
                  v{version.version}
                </a>
                {version.note ? <span className="[overflow-wrap:anywhere]">{version.note}</span> : null}
                <span className="text-sm text-muted-foreground">
                  {readableSize(version.byteSize, format, t)}
                  {version.restoredFrom !== null ? `, ${tf('restoredFrom', { version: String(version.restoredFrom) })}` : ''}
                </span>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2">
                <Who type={version.createdByType} name={version.createdByLabel}>
                  {when(version.createdAt)}
                </Who>
                {canWrite && filesEnabled() && version.version !== file.latestVersion ? (
                  <RestoreVersion fileId={file.id} version={version.version} />
                ) : null}
              </div>
            </li>
          ))}
        </ol>
        {canWrite && filesEnabled() ? (
          <div className="mt-6">
            <NewVersion address={upload} />
          </div>
        ) : null}
      </Section>

      <Section title={t('usesHeading')}>
        <div>
          {visibleUses.length === 0 ? (
            <p className="text-muted-foreground">{t('usesNone')}</p>
          ) : (
            <ul className="rows">
              {visibleUses.map((use) => (
                <li key={use.id} className="row">
                  <Link href={`/pages/${use.id}`} className="row-title cover">
                    {use.title}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Section>

      {canWrite ? (
        <Section title={t('editHeading')}>
          <EditFile
            fileId={file.id}
            name={file.name}
            folder={file.folder}
            pageId={file.pageId}
            folders={folders.map((entry) => entry.folder).filter((entry) => entry !== '')}
            pages={flattenTree(tree)}
            linked={file.pageId !== null && uses.length > 0}
          />
        </Section>
      ) : null}
    </div>
  );
}
