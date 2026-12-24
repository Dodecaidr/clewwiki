'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';

import { Ask } from '@/components/ask';
import { RestoreVersion } from '@/components/files/file-actions';
import { DropArea, PickFiles, UploadList, useUploads } from '@/components/files/uploads';
import { CopyItem } from '@/components/copy-item';
import { Icon } from '@/components/icons';
import { DetailsMenu } from '@/components/ui/details-menu';
import { Input } from '@/components/ui/field';
import { menuItem, menuPanel } from '@/components/ui/menu';
import { Section } from '@/components/ui/section';
import { cn } from '@/lib/utils';
import { spaceFileHref } from '@/lib/spaces/urls';

export interface FilesPanelVersion {
  version: number;
  url: string;
  /** Ready-made: size, who and when. */
  caption: string;
  note: string | null;
  restoredFrom: number | null;
}

export interface FilesPanelItem {
  fileId: string;
  name: string;
  /** The file's permanent address: always its latest version. */
  url: string;
  latestVersion: number;
  versions: FilesPanelVersion[];
}

/**
 * The files attached to a page, each in its versions.
 *
 * Choosing a file with a name the page already has uploads its next version;
 * the address of the file does not change, which is what makes a page the
 * place a release is published. Going back restores an old version as a new
 * one. Whoever watches the page finds each new version in their inbox.
 */
export function FilesPanel({
  pageId,
  files,
  canUpload,
  canWrite,
  canDelete,
  spaceKey,
}: {
  pageId: string;
  spaceKey: string;
  files: FilesPanelItem[];
  /** False when uploads are switched off on the instance, or the page cannot be written. */
  canUpload: boolean;
  /** True for somebody who may put an earlier version back. */
  canWrite: boolean;
  canDelete: boolean;
}) {
  const t = useTranslations('files');
  const tf = useTranslations('pageFiles');
  const [note, setNote] = useState('');
  const trimmed = note.trim();
  const uploads = useUploads(
    useCallback(
      (name: string) =>
        `/api/v1/pages/${pageId}/files/${encodeURIComponent(name)}${trimmed === '' ? '' : `?note=${encodeURIComponent(trimmed)}`}`,
      [pageId, trimmed],
    ),
  );

  if (files.length === 0 && !canUpload) return null;

  const take = (chosen: File[]) => {
    uploads.add(chosen);
    if (chosen.length > 0) setNote('');
  };

  // Nothing attached and nothing on its way: a line, not a card with a form.
  if (files.length === 0 && uploads.items.length === 0) {
    return (
      <DropArea onFiles={take} hint={t('dropPage')}>
        <Section id="files" title={tf('heading')}>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-muted-foreground">
            <span>{t('noneOnPage')}</span>
            <PickFiles label={tf('choose')} onFiles={take} variant="outline" />
          </div>
        </Section>
      </DropArea>
    );
  }

  const card = (
    <Section
      id="files"
      title={tf('heading')}
      note={
        <>
          {files.length > 0 ? <p>{t('fileCount', { count: files.length })}</p> : null}
          <p>{tf('intro')}</p>
        </>
      }
    >
      {files.length > 0 ? (
        <ul className="rows">
          {files.map((file) => (
            <FileRow key={file.fileId} file={file} canWrite={canWrite} canDelete={canDelete} href={spaceFileHref(spaceKey, file.fileId)} />
          ))}
        </ul>
      ) : null}

      {canUpload ? (
        <div className="mt-5 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          <label className="grid max-w-140 gap-2 text-sm">
            <span className="font-semibold">{tf('note')}</span>
            <Input value={note} maxLength={1000} placeholder={tf('notePlaceholder')} onChange={(event) => setNote(event.target.value)} />
          </label>
          <PickFiles label={tf('choose')} onFiles={take} variant="outline" size="md" />
          <div className="sm:col-span-2">
            <UploadList items={uploads.items} onStop={uploads.stop} />
          </div>
        </div>
      ) : null}
    </Section>
  );
  return canUpload ? (
    <DropArea onFiles={take} hint={t('dropPage')}>
      {card}
    </DropArea>
  ) : (
    card
  );
}

function FileRow({
  file,
  canWrite,
  canDelete,
  href,
}: {
  file: FilesPanelItem;
  canWrite: boolean;
  canDelete: boolean;
  /** The file's own page, where it is renamed and moved. */
  href: string;
}) {
  const t = useTranslations('files');
  const tf = useTranslations('pageFiles');
  const router = useRouter();
  const latest = file.versions[0];

  return (
    <li id={`file-${file.fileId}`} className="row target:bg-secondary">
      <div className="grid min-w-0 gap-1">
        <a href={file.url} className="row-title justify-self-start hover:underline" download>
          {file.name}
        </a>
        <span className="text-sm text-muted-foreground">
          {tf('version')}
          {file.latestVersion}
          {latest ? `, ${latest.caption}` : null}
        </span>
        {/* A note is somebody's words: rendered as text, never as markup. */}
        {latest?.note ? <p className="[overflow-wrap:anywhere]">{latest.note}</p> : null}
        {file.versions.length > 1 ? (
          <details>
            <summary className="tlink cursor-pointer list-none justify-self-start text-sm">
              {tf('history')}: {file.versions.length}
            </summary>
            <ol className="rows mt-2">
              {file.versions.map((version) => (
                <li key={version.version} className="row py-2.5 text-sm">
                  <div className="grid min-w-0 gap-0.5">
                    <a href={version.url} className="font-semibold hover:underline" download>
                      {tf('version')}
                      {version.version}
                    </a>
                    <span className="text-muted-foreground">
                      {version.caption}
                      {version.restoredFrom !== null ? `, ${tf('restoredFrom', { version: version.restoredFrom })}` : null}
                    </span>
                    {version.note && version.version !== file.latestVersion ? <span>{version.note}</span> : null}
                  </div>
                  {canWrite && version.version !== file.latestVersion ? (
                    <RestoreVersion fileId={file.fileId} version={version.version} />
                  ) : null}
                </li>
              ))}
            </ol>
          </details>
        ) : null}
      </div>
      <DetailsMenu className="relative shrink-0 max-sm:justify-self-start">
        <summary
          aria-label={t('fileMenu', { name: file.name })}
          title={t('fileMenu', { name: file.name })}
          className="flex size-11 cursor-pointer list-none items-center justify-center hover:bg-secondary"
        >
          <Icon name="more" className="size-5" />
        </summary>
        <div className={cn(menuPanel, 'right-0 max-sm:left-0 max-sm:right-auto')}>
          <Link href={href} className={menuItem}>
            {t('details')}
          </Link>
          <CopyItem label={tf('copyLink')} value={file.url} link />
          {canDelete ? (
            <Ask
              destructive
              triggerClass={cn(menuItem, 'text-destructive')}
              label={t('trash')}
              title={t('trashOne', { name: file.name })}
              description={t('trashOneWhat')}
              confirm={t('trash')}
              onConfirm={async () => {
                const ok = await fetch(`/api/v1/files/${file.fileId}`, { method: 'DELETE', credentials: 'same-origin' }).then(
                  (response) => response.ok,
                  () => false,
                );
                if (ok) router.refresh();
                return ok ? null : t('failedGeneric', { name: file.name });
              }}
            />
          ) : null}
        </div>
      </DetailsMenu>
    </li>
  );
}
