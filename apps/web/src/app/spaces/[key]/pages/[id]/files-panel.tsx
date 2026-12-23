'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';

import { DropArea, PickFiles, UploadList, useUploads } from '@/components/files/uploads';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/field';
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

export interface FilesPanelLabels {
  heading: string;
  intro: string;
  empty: string;
  choose: string;
  note: string;
  notePlaceholder: string;
  history: string;
  version: string;
  restoredFrom: string;
  restore: string;
  restoreConfirm: string;
  remove: string;
  removeConfirm: string;
  copyLink: string;
  copied: string;
  errorGeneric: string;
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
  labels,
  canUpload,
  canWrite,
  canDelete,
  spaceKey,
}: {
  pageId: string;
  spaceKey: string;
  files: FilesPanelItem[];
  labels: FilesPanelLabels;
  /** False when uploads are switched off on the instance, or the page cannot be written. */
  canUpload: boolean;
  /** True for somebody who may put an earlier version back. */
  canWrite: boolean;
  canDelete: boolean;
}) {
  const t = useTranslations('files');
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
        <section id="files" aria-label={labels.heading} className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          <span>{t('noneOnPage')}</span>
          <PickFiles label={labels.choose} onFiles={take} variant="outline" />
        </section>
      </DropArea>
    );
  }

  const card = (
    <Card id="files">
      <CardHeader>
        <CardTitle>{files.length > 0 ? `${labels.heading} (${files.length})` : labels.heading}</CardTitle>
      </CardHeader>
      <CardBody className="grid gap-4">
        <p className="text-sm text-muted-foreground">{files.length > 0 ? labels.intro : labels.empty}</p>

        {files.length > 0 ? (
          <ul className="grid gap-3">
            {files.map((file) => (
              <FileRow key={file.fileId} file={file} labels={labels} canWrite={canWrite} canDelete={canDelete} href={spaceFileHref(spaceKey, file.fileId)} />
            ))}
          </ul>
        ) : null}

        {canUpload ? (
          <div className="grid gap-2 border-t border-border pt-4 sm:grid-cols-[1fr_auto] sm:items-end">
            <label className="grid gap-1 text-sm">
              <span className="font-medium">{labels.note}</span>
              <Input
                value={note}
                maxLength={1000}
                placeholder={labels.notePlaceholder}
                onChange={(event) => setNote(event.target.value)}
              />
            </label>
            <PickFiles label={labels.choose} onFiles={take} />
            <div className="sm:col-span-2">
              <UploadList items={uploads.items} onStop={uploads.stop} />
            </div>
          </div>
        ) : null}
      </CardBody>
    </Card>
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
  labels,
  canWrite,
  canDelete,
  href,
}: {
  file: FilesPanelItem;
  labels: FilesPanelLabels;
  canWrite: boolean;
  canDelete: boolean;
  /** The file's own page, where it is renamed and moved. */
  href: string;
}) {
  const t = useTranslations('files');
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const latest = file.versions[0];

  async function send(path: string, method: 'POST' | 'DELETE', body?: unknown) {
    setPending(true);
    setFailed(false);
    try {
      const response = await fetch(path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: 'same-origin',
      });
      if (!response.ok) setFailed(true);
      else router.refresh();
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <li id={`file-${file.fileId}`} className="grid gap-2 rounded-(--radius-base) border border-border px-3 py-2 target:border-foreground/40">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <a href={file.url} className="font-medium break-all underline-offset-2 hover:underline" download>
          {file.name}
        </a>
        <span className="font-mono text-xs text-muted-foreground">{`${labels.version}${file.latestVersion}`}</span>
        {latest ? <span className="text-xs text-muted-foreground">{latest.caption}</span> : null}
        <button
          type="button"
          className="text-xs underline underline-offset-2"
          onClick={() => {
            void navigator.clipboard?.writeText(new URL(file.url, window.location.origin).toString()).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            });
          }}
        >
          {copied ? labels.copied : labels.copyLink}
        </button>
        <Link href={href} className="text-xs underline underline-offset-2">
          {t('details')}
        </Link>
      </div>
      {/* A note is somebody's words: rendered as text, never as markup. */}
      {latest?.note ? <p className="text-sm text-muted-foreground">{latest.note}</p> : null}

      {file.versions.length > 1 || canWrite ? (
        <details>
          <summary className="cursor-pointer text-xs text-muted-foreground">{`${labels.history} (${file.versions.length})`}</summary>
          <ol className="mt-2 grid gap-2">
            {file.versions.map((version) => (
              <li key={version.version} className="grid gap-0.5 text-sm">
                <span className="flex flex-wrap items-baseline gap-x-3">
                  <a href={version.url} className="font-mono text-xs underline underline-offset-2" download>
                    {`${labels.version}${version.version}`}
                  </a>
                  <span className="text-xs text-muted-foreground">{version.caption}</span>
                  {version.restoredFrom !== null ? (
                    <span className="text-xs text-muted-foreground">
                      {labels.restoredFrom.replace('{version}', String(version.restoredFrom))}
                    </span>
                  ) : null}
                  {canWrite && version.version !== file.latestVersion ? (
                    <button
                      type="button"
                      className="text-xs underline underline-offset-2 disabled:opacity-60"
                      disabled={pending}
                      onClick={() => {
                        if (window.confirm(labels.restoreConfirm.replace('{version}', String(version.version)))) {
                          void send(`/api/v1/files/${file.fileId}/restore`, 'POST', { version: version.version });
                        }
                      }}
                    >
                      {labels.restore}
                    </button>
                  ) : null}
                </span>
                {version.note && version.version !== file.latestVersion ? (
                  <span className="text-xs text-muted-foreground">{version.note}</span>
                ) : null}
              </li>
            ))}
          </ol>
          {canDelete ? (
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              disabled={pending}
              onClick={() => {
                if (window.confirm(labels.removeConfirm)) void send(`/api/v1/files/${file.fileId}`, 'DELETE');
              }}
            >
              {labels.remove}
            </Button>
          ) : null}
        </details>
      ) : null}
      {failed ? (
        <span role="alert" className="text-xs text-destructive">
          {labels.errorGeneric}
        </span>
      ) : null}
    </li>
  );
}
