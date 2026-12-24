'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';

import { Ask } from '@/components/ask';
import { FolderSelect } from './folders';
import { DropArea, PickFiles, UploadList, useUploads } from './uploads';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';

type Failure = 'failedTaken' | 'failedFolder' | 'failedGeneric';

async function send(path: string, method: string, body?: unknown): Promise<number> {
  try {
    const response = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return response.ok ? 200 : response.status;
  } catch {
    return 0;
  }
}

const failureOf = (status: number): Failure =>
  status === 409 ? 'failedTaken' : status === 400 ? 'failedFolder' : 'failedGeneric';

/** Adds a version to a file: whatever the chosen file is called, it goes under this one's name. */
export function NewVersion({ address }: { address: string }) {
  const t = useTranslations('files');
  const tf = useTranslations('pageFiles');
  const [note, setNote] = useState('');
  const trimmed = note.trim();
  const uploads = useUploads(
    useCallback(
      () => (trimmed === '' ? address : `${address}${address.includes('?') ? '&' : '?'}note=${encodeURIComponent(trimmed)}`),
      [address, trimmed],
    ),
  );
  const take = (files: File[]) => {
    uploads.add(files.slice(0, 1));
    setNote('');
  };
  return (
    <DropArea onFiles={take} hint={t('dropVersion')} className="grid gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid min-w-56 max-w-140 flex-1 gap-2 text-sm">
          <span className="font-semibold">{tf('note')}</span>
          <Input value={note} maxLength={1000} placeholder={tf('notePlaceholder')} onChange={(event) => setNote(event.target.value)} />
        </label>
        <PickFiles label={t('uploadVersion')} multiple={false} onFiles={take} />
      </div>
      <UploadList items={uploads.items} onStop={uploads.stop} />
    </DropArea>
  );
}

export function RestoreVersion({ fileId, version }: { fileId: string; version: number }) {
  const t = useTranslations('pageFiles');
  const router = useRouter();
  return (
    <Ask
      label={t('restore')}
      title={t('restoreAsk', { version })}
      description={t('restoreWhat')}
      confirm={t('restore')}
      onConfirm={async () => {
        const done = (await send(`/api/v1/files/${fileId}/restore`, 'POST', { version })) === 200;
        router.refresh();
        return done ? null : t('restoreFailed');
      }}
    />
  );
}

/** The name of a file and where it is: a folder of the space, or one of its pages. */
export function EditFile({
  fileId,
  name,
  folder,
  pageId,
  folders,
  pages,
  linked,
}: {
  fileId: string;
  name: string;
  folder: string;
  pageId: string | null;
  folders: string[];
  pages: Array<{ id: string; title: string; depth: number }>;
  /** True when pages link to it by an address that a rename or a move changes. */
  linked: boolean;
}) {
  const t = useTranslations('files');
  const router = useRouter();
  const [nextName, setNextName] = useState(name);
  const [place, setPlace] = useState<'folder' | 'page'>(pageId === null ? 'folder' : 'page');
  const [nextFolder, setNextFolder] = useState(folder);
  const [nextPage, setNextPage] = useState(pageId ?? '');
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<'saved' | Failure | null>(null);
  const home =
    place === 'folder'
      ? pageId !== null || nextFolder !== folder
        ? { folder: nextFolder }
        : {}
      : nextPage !== '' && nextPage !== pageId
        ? { page_id: nextPage }
        : {};
  const change = { ...(nextName !== name ? { name: nextName } : {}), ...home };
  const nothing = Object.keys(change).length === 0;

  return (
    <form
      onChange={() => setResult(null)}
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (nothing) return;
        setPending(true);
        void send(`/api/v1/files/${fileId}`, 'PATCH', change).then((status) => {
          setPending(false);
          setResult(status === 200 ? 'saved' : failureOf(status));
          if (status === 200) router.refresh();
        });
      }}
    >
      <Field label={t('columnName')} htmlFor="file-name">
        <Input id="file-name" value={nextName} required maxLength={200} onChange={(event) => setNextName(event.target.value)} />
      </Field>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">{t('columnPlace')}</legend>
        <div className="options">
          {(['folder', 'page'] as const).map((value) => (
            <label key={value} className="option">
              <input type="radio" name="place" checked={place === value} onChange={() => setPlace(value)} />
              <span className="option-name">{t(value === 'folder' ? 'inFolder' : 'onPage')}</span>
            </label>
          ))}
        </div>
        <div className="mt-3 max-w-[35rem]">
          {place === 'folder' ? (
            <FolderSelect aria-label={t('inFolder')} folders={folders} value={nextFolder} onChange={setNextFolder} />
          ) : (
            <Select aria-label={t('onPage')} value={nextPage} onChange={(event) => setNextPage(event.target.value)}>
              <option value="" disabled>
                {t('choosePage')}
              </option>
              {pages.map((page) => (
                <option key={page.id} value={page.id}>
                  {`${'\u2003'.repeat(page.depth)}${page.title}`}
                </option>
              ))}
            </Select>
          )}
        </div>
      </fieldset>
      {linked && !nothing ? <p className="text-sm text-muted-foreground">{t('linksBreak')}</p> : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" disabled={pending || nothing}>
          {t('save')}
        </Button>
        {result === 'saved' ? (
          <span role="status" className="text-sm text-muted-foreground">
            {t('saved')}
          </span>
        ) : null}
        {result !== null && result !== 'saved' ? (
          <span role="alert" className="text-sm text-destructive">
            {t(result, { name: nextName })}
          </span>
        ) : null}
      </div>
    </form>
  );
}

export function TrashFile({ fileId, name, backHref }: { fileId: string; name: string; backHref: string }) {
  const t = useTranslations('files');
  const router = useRouter();
  return (
    <Ask
      destructive
      label={t('trash')}
      title={t('trashOne', { name })}
      description={t('trashOneWhat')}
      confirm={t('trash')}
      onConfirm={async () => {
        const done = (await send(`/api/v1/files/${fileId}`, 'DELETE')) === 200;
        if (done) {
          router.push(backHref);
          router.refresh();
        }
        return done ? null : t('failedGeneric', { name });
      }}
    />
  );
}
