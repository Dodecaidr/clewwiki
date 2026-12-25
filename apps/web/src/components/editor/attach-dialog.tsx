'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { EditorDialog } from './editor-dialog';
import { EditorIcon } from './editor-icons';
import { isAllowedImageSource } from './schema';
import { UPLOADABLE_IMAGE_TYPES } from './uploads';
import type { UploadPlace } from './uploads';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';

interface WikiFile {
  file_id: string;
  name: string;
  url: string;
  page_title: string | null;
}

const LOOK_DELAY_MS = 200;

/** Where a picture or a file comes from: this device, the files of the wiki or, for a picture, an address. */
export function AttachDialog({
  kind,
  place,
  onCancel,
  onFiles,
  onChosen,
}: {
  kind: 'image' | 'file';
  /** Absent where nothing can be uploaded. */
  place?: UploadPlace;
  onCancel: () => void;
  /** Files of this device, to be sent. */
  onFiles: (files: File[]) => void;
  /** Something that has an address already. */
  onChosen: (url: string, name: string) => void;
}) {
  const t = useTranslations('editor');
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [files, setFiles] = useState<WikiFile[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [address, setAddress] = useState('');
  const spaceKey = place?.spaceKey;

  useEffect(() => {
    if (spaceKey === undefined) return;
    const stop = new AbortController();
    const timer = setTimeout(() => {
      const search = new URLSearchParams({ sort: 'updated', limit: '30', ...(query.trim() ? { q: query.trim() } : {}), ...(kind === 'image' ? { type: 'image' } : {}) });
      fetch(`/api/v1/spaces/${encodeURIComponent(spaceKey)}/files?${search}`, { signal: stop.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error(String(response.status));
          setFiles(((await response.json()) as { files: WikiFile[] }).files);
          setFailed(false);
        })
        .catch(() => {
          if (!stop.signal.aborted) setFailed(true);
        });
    }, LOOK_DELAY_MS);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [kind, query, spaceKey]);

  const target = address.trim();
  const valid = target === '' || isAllowedImageSource(target);
  const insertAddress = () => {
    if (target !== '' && valid) onChosen(target, '');
  };

  return (
    <EditorDialog
      open
      onClose={onCancel}
      title={t(kind === 'image' ? 'imageTitle' : 'fileTitle')}
      footer={
        <Button variant="outline" size="sm" onClick={onCancel}>
          {t('dialogCancel')}
        </Button>
      }
    >
      <div className="grid gap-5">
        {place ? (
          <div className="grid justify-items-start gap-2">
            <Button autoFocus onClick={() => input.current?.click()}>
              {t('attachDevice')}
            </Button>
            <p className="text-sm text-muted-foreground">{t(kind === 'image' ? 'imageFileHint' : 'fileHint')}</p>
            <input
              ref={input}
              type="file"
              hidden
              multiple
              accept={kind === 'image' ? UPLOADABLE_IMAGE_TYPES.join(',') : undefined}
              onChange={(event) => {
                const chosen = [...(event.target.files ?? [])];
                if (chosen.length > 0) onFiles(chosen);
              }}
            />
          </div>
        ) : null}
        {place ? (
          <div className="grid gap-2">
            <Field label={t('attachWiki')} htmlFor="attach-search">
              <Input id="attach-search" value={query} placeholder={t('attachSearch')} autoComplete="off" onChange={(event) => setQuery(event.target.value)} />
            </Field>
            {files && files.length > 0 ? (
              <ul className="max-h-64 overflow-y-auto border-t border-foreground">
                {files.map((file) => (
                  <li key={file.file_id}>
                    <button
                      type="button"
                      onClick={() => onChosen(file.url, file.name)}
                      className="flex min-h-12 w-full cursor-pointer items-center gap-3 border-b border-border px-1 py-1.5 text-left hover:bg-secondary"
                    >
                      {kind === 'image' ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={file.url} alt="" loading="lazy" className="size-10 shrink-0 object-cover" />
                      ) : (
                        <EditorIcon name="file" />
                      )}
                      <span className="min-w-0">
                        <span className="block [overflow-wrap:anywhere]">{file.name}</span>
                        <span className="block truncate text-sm text-muted-foreground">
                          {file.page_title ? t('attachOnPage', { title: file.page_title }) : t('attachInSpace')}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p role="status" className="text-sm text-muted-foreground">
                {failed ? t('attachFailed') : files === null ? t('attachLooking') : t(kind === 'image' ? 'attachNoImages' : 'attachNoFiles')}
              </p>
            )}
          </div>
        ) : null}
        {kind === 'image' ? (
          <Field label={t('imageUrl')} htmlFor="image-src" hint={t('imageUploadsNote')} error={valid ? undefined : t('imageInvalid')}>
            <Input
              id="image-src"
              value={address}
              placeholder="https://"
              autoComplete="off"
              onChange={(event) => setAddress(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return;
                event.preventDefault();
                insertAddress();
              }}
            />
          </Field>
        ) : null}
        {kind === 'image' && target !== '' ? (
          <div>
            <Button size="sm" disabled={!valid} onClick={insertAddress}>
              {t('imageInsert')}
            </Button>
          </div>
        ) : null}
      </div>
    </EditorDialog>
  );
}
