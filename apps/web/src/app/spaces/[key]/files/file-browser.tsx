'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';

import { FolderMenu, FolderSelect } from '@/components/files/folders';
import { DropArea, PickFiles, UploadList, useUploads } from '@/components/files/uploads';
import { Button } from '@/components/ui/button';

export interface FileRow {
  id: string;
  name: string;
  href: string;
  download: string;
  /** Where it is: a page, or a folder of the space. */
  place: { label: string; href: string };
  version: number;
  size: string;
  updated: string;
  by: string;
}

export interface FolderRow {
  path: string;
  href: string;
  /** What is in it, at any depth. */
  files: number;
  folders: number;
}

/**
 * The files of a space as a table, with what can be done to several at once.
 * Uploads go into the folder that is open; elsewhere, outside any folder.
 */
export function FileBrowser({
  spaceKey,
  rows,
  subfolders,
  showPlace,
  folder,
  folders,
  canUpload,
  canWrite,
  canDelete,
}: {
  spaceKey: string;
  rows: FileRow[];
  /** Folders listed above the files. */
  subfolders: FolderRow[];
  /** Whether the list is of more than one place, so that each row has to say its own. */
  showPlace: boolean;
  /** The open folder, `null` when the list is not of one folder. */
  folder: string | null;
  folders: string[];
  canUpload: boolean;
  canWrite: boolean;
  canDelete: boolean;
}) {
  const t = useTranslations('files');
  const router = useRouter();
  const [chosen, setChosen] = useState<string[]>([]);
  const [target, setTarget] = useState('');
  const [moving, setMoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ name: string; reason: 'taken' | 'folder' | 'generic' }[]>([]);
  const query = folder ? `?folder=${encodeURIComponent(folder)}` : '';
  const addressOf = useCallback(
    (name: string) => `/api/v1/spaces/${encodeURIComponent(spaceKey)}/files/${encodeURIComponent(name)}${query}`,
    [spaceKey, query],
  );
  const uploads = useUploads(addressOf);
  // A row that has gone from the list is no longer chosen.
  const selected = rows.filter((row) => chosen.includes(row.id));
  const contents = (entry: FolderRow) =>
    entry.files + entry.folders === 0
      ? t('folderEmpty')
      : [
          ...(entry.folders > 0 ? [t('folderCount', { count: entry.folders })] : []),
          ...(entry.files > 0 ? [t('fileCount', { count: entry.files })] : []),
        ].join(' · ');
  const all = rows.length > 0 && selected.length === rows.length;

  async function each(send: (row: FileRow) => Promise<Response>) {
    setBusy(true);
    const problems: typeof failed = [];
    for (const row of selected) {
      const status = await send(row).then(
        (response) => (response.ok ? 200 : response.status),
        () => 0,
      );
      if (status !== 200) {
        problems.push({ name: row.name, reason: status === 409 ? 'taken' : status === 400 ? 'folder' : 'generic' });
      }
    }
    setFailed(problems);
    setChosen(selected.filter((row) => problems.some((problem) => problem.name === row.name)).map((row) => row.id));
    setBusy(false);
    setMoving(false);
    router.refresh();
  }

  const body = (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      {canUpload ? (
        <div className="grid gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <PickFiles label={t('upload')} onFiles={uploads.add} />
            <p className="text-xs text-muted-foreground">
              {folder ? t('uploadInto', { folder }) : t('uploadLoose')}
            </p>
          </div>
          <UploadList items={uploads.items} onStop={uploads.stop} />
        </div>
      ) : null}

      {selected.length > 0 ? (
        <div className="grid gap-3 rounded-(--radius-base) border border-border bg-muted p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span role="status" className="mr-auto font-medium">
              {t('chosen', { count: selected.length })}
            </span>
            <Button variant="outline" size="sm" className="max-lg:h-11" disabled={busy} onClick={() => setMoving(!moving)}>
              {t('moveChosen')}
            </Button>
            {canDelete ? (
              <Button
                variant="outline"
                size="sm"
                className="max-lg:h-11"
                disabled={busy}
                onClick={() => {
                  if (window.confirm(t('trashConfirm', { count: selected.length }))) {
                    void each((row) => fetch(`/api/v1/files/${row.id}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } }));
                  }
                }}
              >
                {t('trashChosen')}
              </Button>
            ) : null}
            <Button variant="ghost" size="sm" className="max-lg:h-11" onClick={() => setChosen([])}>
              {t('clearChosen')}
            </Button>
          </div>
          {moving ? (
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void each((row) =>
                  fetch(`/api/v1/files/${row.id}`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ folder: target }),
                  }),
                );
              }}
            >
              <label className="grid min-w-56 flex-1 gap-1">
                <span>{t('moveTo')}</span>
                <FolderSelect folders={folders} value={target} onChange={setTarget} />
              </label>
              <Button type="submit" disabled={busy}>
                {t('move')}
              </Button>
              <p className="w-full text-xs text-muted-foreground">{t('moveHint')}</p>
            </form>
          ) : null}
        </div>
      ) : null}
      {failed.length > 0 ? (
        <ul role="alert" className="grid gap-1 text-sm text-destructive">
          {failed.map((problem) => (
            <li key={problem.name}>
              {t(problem.reason === 'taken' ? 'failedTaken' : problem.reason === 'folder' ? 'failedFolder' : 'failedGeneric', {
                name: problem.name,
              })}
            </li>
          ))}
        </ul>
      ) : null}

      {rows.length + subfolders.length > 0 ? (
        <table className="block w-full text-sm sm:table">
          <thead className="hidden text-left text-xs text-muted-foreground sm:table-header-group">
            <tr className="border-b border-border">
              {canWrite ? (
                <th scope="col" className="w-8 py-2">
                  {rows.length > 0 ? (
                    <input
                      type="checkbox"
                      aria-label={t('chooseAll')}
                      checked={all}
                      onChange={() => setChosen(all ? [] : rows.map((row) => row.id))}
                      className="size-4 align-middle"
                    />
                  ) : null}
                </th>
              ) : null}
              <th scope="col" className="py-2 pr-3 font-medium">{t('columnName')}</th>
              {showPlace ? <th scope="col" className="py-2 pr-3 font-medium">{t('columnPlace')}</th> : null}
              <th scope="col" className="py-2 pr-3 text-right font-medium">{t('columnSize')}</th>
              <th scope="col" className="py-2 font-medium">{t('columnUpdated')}</th>
            </tr>
          </thead>
          <tbody className="block sm:table-row-group">
            {subfolders.map((entry) => (
              <tr
                key={entry.path}
                className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 border-b border-border py-1 sm:table-row sm:py-0"
              >
                {canWrite ? <td className="hidden sm:table-cell" /> : null}
                <td className="col-span-2 min-w-0 sm:py-1.5 sm:pr-3">
                  <Link href={entry.href} className="flex min-w-0 items-center gap-2 font-medium max-sm:min-h-11">
                    <FolderIcon />
                    <span className="sr-only">{t('folderWord')}</span>
                    <span className="min-w-0 break-words underline-offset-2 hover:underline">{entry.path.split('/').at(-1)}</span>
                    <span className="text-xs font-normal text-muted-foreground sm:hidden">{contents(entry)}</span>
                  </Link>
                </td>
                {showPlace ? (
                  <td className="hidden text-muted-foreground sm:table-cell sm:py-1.5 sm:pr-3">
                    {entry.path.split('/').slice(0, -1).join('/') || t('top')}
                  </td>
                ) : null}
                <td className="hidden whitespace-nowrap text-right text-muted-foreground sm:table-cell sm:py-1.5 sm:pr-3">
                  {contents(entry)}
                </td>
                <td className="sm:py-1.5">
                  {canWrite ? (
                    <div className="flex justify-end">
                      <FolderMenu
                        spaceKey={spaceKey}
                        path={entry.path}
                        files={entry.files}
                        folders={folders}
                        canDelete={canDelete}
                        open={false}
                      />
                    </div>
                  ) : null}
                </td>
              </tr>
            ))}
            {rows.map((row) => (
              // On a phone a row is a card: the name with its tick, the rest below it.
              <tr
                key={row.id}
                className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 border-b border-border py-2 align-top sm:table-row sm:py-0"
              >
                {canWrite ? (
                  <td className="sm:py-2">
                    <label className="flex items-center max-sm:size-11 max-sm:justify-center">
                      <input
                        type="checkbox"
                        aria-label={t('choose', { name: row.name })}
                        checked={chosen.includes(row.id)}
                        onChange={() =>
                          setChosen((list) => (list.includes(row.id) ? list.filter((id) => id !== row.id) : [...list, row.id]))
                        }
                        className="size-4 align-middle"
                      />
                    </label>
                  </td>
                ) : (
                  <td className="hidden max-sm:block" aria-hidden />
                )}
                <td className="min-w-0 sm:py-2 sm:pr-3">
                  <Link href={row.href} className="font-medium break-all underline-offset-2 hover:underline">
                    {row.name}
                  </Link>{' '}
                  <span className="font-mono text-xs text-muted-foreground">{`v${row.version}`}</span>{' '}
                  <a
                    href={row.download}
                    download
                    aria-label={t('downloadLabel', { name: row.name })}
                    className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
                  >
                    {t('download')}
                  </a>
                </td>
                {showPlace ? (
                  <td className="col-start-2 min-w-0 text-xs text-muted-foreground sm:py-2 sm:pr-3 sm:text-sm">
                    <Link href={row.place.href} className="break-words underline-offset-2 hover:text-foreground hover:underline">
                      {row.place.label}
                    </Link>
                  </td>
                ) : null}
                <td className="col-start-2 whitespace-nowrap text-xs text-muted-foreground sm:py-2 sm:pr-3 sm:text-right sm:text-sm">
                  {row.size}
                </td>
                <td className="col-start-2 text-xs text-muted-foreground sm:py-2 sm:text-sm">{`${row.updated}, ${row.by}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  );

  return canUpload ? (
    <DropArea onFiles={uploads.add} hint={t('dropHint')} className="min-h-64">
      {body}
    </DropArea>
  ) : (
    body
  );
}

function FolderIcon() {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className="size-4 shrink-0 text-muted-foreground" fill="currentColor">
      <path d="M1.5 3.5a1 1 0 0 1 1-1h3.4l1.6 1.7h6a1 1 0 0 1 1 1v7.3a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z" />
    </svg>
  );
}
