'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';
import type { ReactNode } from 'react';

import type { Crumb } from '@/components/breadcrumbs';
import { closeMenu } from '@/components/confirm-action';
import { EditorDialog } from '@/components/editor/editor-dialog';
import { FolderMenu, FolderSelect } from '@/components/files/folders';
import { DropArea, PickFiles, UploadList, useUploads } from '@/components/files/uploads';
import { Icon } from '@/components/icons';
import { PageHead } from '@/components/page-head';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/card';
import { DetailsMenu } from '@/components/ui/details-menu';
import { menuItem, menuPanel } from '@/components/ui/menu';
import { Outcome } from '@/components/ui/outcome';
import { Who } from '@/components/who';
import { cn } from '@/lib/utils';

export interface FileRow {
  id: string;
  name: string;
  href: string;
  download: string;
  /** Where it is: a page, or a folder of the space. */
  place: { label: string; href: string };
  version: number;
  size: string;
  /** What follows the last dot, in capitals. */
  kind: string;
  updated: string;
  by: { type: 'user' | 'agent'; name: string };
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
  head,
  actions,
  children,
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
  head: { title: string; lead?: string; crumbs: Crumb[]; crumbsLabel: string };
  /** What can be done here besides uploading. */
  actions?: ReactNode;
  /** The filters and what they found, between the title and the list. */
  children?: ReactNode;
}) {
  const t = useTranslations('files');
  const tc = useTranslations('common');
  const router = useRouter();
  const [chosen, setChosen] = useState<string[]>([]);
  const [target, setTarget] = useState('');
  /** What is being asked about the chosen files. */
  const [asking, setAsking] = useState<'move' | 'delete' | null>(null);
  const [busy, setBusy] = useState(false);
  /** What has just been done to the chosen files, said once above the list. */
  const [done, setDone] = useState('');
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
        ].join(', ');
  const all = rows.length > 0 && selected.length === rows.length;

  async function each(send: (row: FileRow) => Promise<Response>) {
    setBusy(true);
    setDone('');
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
    const count = selected.length - problems.length;
    if (count > 0) {
      setDone(asking === 'move' ? t('movedDone', { count, folder: target || t('top') }) : t('trashedDone', { count }));
    }
    setChosen(selected.filter((row) => problems.some((problem) => problem.name === row.name)).map((row) => row.id));
    setBusy(false);
    setAsking(null);
    router.refresh();
  }

  const ask = (what: 'move' | 'delete', ids?: string[]) => {
    if (ids) setChosen(ids);
    setTarget('');
    setAsking(what);
  };

  const body = (
    <>
      <PageHead
        title={head.title}
        crumbsLabel={head.crumbsLabel}
        crumbs={head.crumbs}
        lead={head.lead}
        actions={
          <>
            {canUpload ? <PickFiles label={t('upload')} size="sm" onFiles={uploads.add} /> : null}
            {actions}
          </>
        }
      />
      {children}

      {uploads.items.length > 0 ? (
        <div className="mb-6">
          <UploadList items={uploads.items} onStop={uploads.stop} />
        </div>
      ) : null}

      {selected.length > 0 ? (
        <div className="band sticky top-0 z-20 mb-4 border-b-2 border-foreground">
          <span role="status" className="font-semibold">
            {t('chosen', { count: selected.length })}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" disabled={busy} onClick={() => ask('move')}>
              {t('moveChosen')}
            </Button>
            {canDelete ? (
              <Button variant="destructive" size="sm" disabled={busy} onClick={() => ask('delete')}>
                {t('trashChosen')}
              </Button>
            ) : null}
            <Button variant="ghost" size="sm" onClick={() => setChosen([])}>
              {t('clearChosen')}
            </Button>
          </div>
        </div>
      ) : null}
      {asking !== null && selected.length > 0 ? (
        <EditorDialog
          open
          onClose={() => setAsking(null)}
          title={asking === 'move' ? t('moveCount', { count: selected.length }) : selected.length === 1 ? t('trashOne', { name: selected[0]!.name }) : t('trashCount', { count: selected.length })}
          footer={
            <>
              <Button variant="outline" size="sm" onClick={() => setAsking(null)}>
                {t('cancel')}
              </Button>
              <Button type="submit" form="files-ask" size="sm" variant={asking === 'delete' ? 'destructive' : 'primary'} disabled={busy}>
                {busy ? tc('loading') : asking === 'move' ? t('move') : t('trashChosen')}
              </Button>
            </>
          }
        >
          <form
            id="files-ask"
            className="grid gap-3 text-sm"
            onSubmit={(event) => {
              event.preventDefault();
              const headers = { 'Content-Type': 'application/json' };
              void each((row) =>
                asking === 'move'
                  ? fetch(`/api/v1/files/${row.id}`, { method: 'PATCH', headers, body: JSON.stringify({ folder: target }) })
                  : fetch(`/api/v1/files/${row.id}`, { method: 'DELETE', headers }),
              );
            }}
          >
            {asking === 'move' ? (
              <>
                <label className="grid gap-1.5">
                  <span className="font-semibold">{t('moveTo')}</span>
                  <FolderSelect folders={folders} value={target} onChange={setTarget} />
                </label>
                <p className="text-muted-foreground">{t('moveHint')}</p>
              </>
            ) : (
              <p>{t(selected.length === 1 ? 'trashOneWhat' : 'trashWhat')}</p>
            )}
          </form>
        </EditorDialog>
      ) : null}
      <Outcome at={done}>
        <Alert tone="success" className="mb-4">
          {done}
        </Alert>
      </Outcome>
      {failed.length > 0 ? (
        <Alert tone="error" className="mb-4">
          <ul className="grid gap-1">
            {failed.map((problem) => (
              <li key={problem.name}>
                {t(problem.reason === 'taken' ? 'failedTaken' : problem.reason === 'folder' ? 'failedFolder' : 'failedGeneric', {
                  name: problem.name,
                })}
              </li>
            ))}
          </ul>
        </Alert>
      ) : null}

      {rows.length + subfolders.length > 0 ? (
        <table className="block w-full border-collapse sm:table">
          <thead className="hidden text-left text-sm sm:table-header-group">
            <tr className="border-b-2 border-foreground">
              {canWrite ? (
                <th scope="col" className="w-9 py-2.5">
                  {rows.length > 0 ? (
                    <input
                      type="checkbox"
                      aria-label={t('chooseAll')}
                      checked={all}
                      onChange={() => setChosen(all ? [] : rows.map((row) => row.id))}
                      className="size-4.5 align-middle"
                    />
                  ) : null}
                </th>
              ) : null}
              <th scope="col" className="py-2.5 pr-4 font-semibold">{t('columnName')}</th>
              {showPlace ? <th scope="col" className="py-2.5 pr-4 font-semibold">{t('columnPlace')}</th> : null}
              <th scope="col" className="hidden py-2.5 pr-4 font-semibold md:table-cell">{t('typeLabel')}</th>
              <th scope="col" className="py-2.5 pr-4 font-semibold">{t('columnUpdated')}</th>
              <th scope="col" className="py-2.5 pr-4 text-right font-semibold">{t('columnSize')}</th>
              <th scope="col" className="w-11">
                <span className="sr-only">{t('columnActions')}</span>
              </th>
            </tr>
          </thead>
          <tbody className="block sm:table-row-group">
            {subfolders.map((entry) => (
              <tr
                key={entry.path}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 border-b border-border py-1 sm:table-row sm:py-0"
              >
                {canWrite ? <td className="hidden sm:table-cell" /> : null}
                <td className="min-w-0 sm:py-2 sm:pr-4">
                  <Link href={entry.href} className="flex min-w-0 items-center gap-2.5 font-semibold hover:underline max-sm:min-h-11">
                    <Icon name="folder" className="size-5" />
                    <span className="sr-only">{t('folderWord')}</span>
                    <span className="min-w-0 [overflow-wrap:anywhere]">{entry.path.split('/').at(-1)}</span>
                    <span className="text-sm font-normal text-muted-foreground sm:hidden">{contents(entry)}</span>
                  </Link>
                </td>
                {showPlace ? (
                  <td className="hidden text-muted-foreground sm:table-cell sm:py-2 sm:pr-4">
                    {entry.path.split('/').slice(0, -1).join('/') || t('top')}
                  </td>
                ) : null}
                <td className="hidden md:table-cell" />
                <td colSpan={2} className="hidden text-muted-foreground sm:table-cell sm:py-2 sm:pr-4">
                  {contents(entry)}
                </td>
                <td className="sm:py-1">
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
                className={cn(
                  'grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-1 border-b border-border py-1.5 sm:table-row sm:py-0',
                  chosen.includes(row.id) && 'bg-muted',
                )}
              >
                {canWrite ? (
                  <td className="sm:py-2">
                    <label className="flex items-center max-sm:size-11 max-sm:justify-center sm:min-h-9">
                      <input
                        type="checkbox"
                        aria-label={t('choose', { name: row.name })}
                        checked={chosen.includes(row.id)}
                        onChange={() =>
                          setChosen((list) => (list.includes(row.id) ? list.filter((id) => id !== row.id) : [...list, row.id]))
                        }
                        className="size-4.5"
                      />
                    </label>
                  </td>
                ) : (
                  <td className="hidden max-sm:block" aria-hidden />
                )}
                <td className="min-w-0 sm:py-2 sm:pr-4">
                  <Link href={row.href} className="flex min-w-0 items-center gap-2.5 font-semibold hover:underline max-sm:min-h-11">
                    <Icon name="file" className="size-5 max-sm:hidden" />
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      {row.name}
                      {row.version > 1 ? <span className="font-normal text-muted-foreground">{` v${row.version}`}</span> : null}
                    </span>
                  </Link>
                </td>
                {showPlace ? (
                  <td className="min-w-0 text-muted-foreground max-sm:order-last max-sm:col-start-2 max-sm:text-sm sm:py-2 sm:pr-4">
                    <Link href={row.place.href} className="[overflow-wrap:anywhere] hover:underline">
                      {row.place.label}
                    </Link>
                  </td>
                ) : null}
                <td className="hidden text-muted-foreground md:table-cell md:py-2 md:pr-4">{row.kind}</td>
                <td className="min-w-0 max-sm:order-last max-sm:col-start-2 sm:py-2 sm:pr-4">
                  <Who type={row.by.type} name={row.by.name}>
                    {row.updated}
                    <span className="sm:hidden">, {row.size}</span>
                  </Who>
                </td>
                <td className="hidden whitespace-nowrap text-right sm:table-cell sm:py-2 sm:pr-4">{row.size}</td>
                <td className="sm:py-1">
                  <DetailsMenu className="relative ml-auto w-fit">
                    <summary
                      aria-label={t('fileMenu', { name: row.name })}
                      title={t('fileMenu', { name: row.name })}
                      className="flex size-9 cursor-pointer list-none items-center justify-center hover:bg-secondary max-lg:size-11"
                    >
                      <Icon name="more" className="size-5" />
                    </summary>
                    <div className={cn(menuPanel, 'right-0')}>
                      <a href={row.download} download className={menuItem}>
                        {t('download')}
                      </a>
                      {canWrite ? (
                        <button
                          type="button"
                          className={menuItem}
                          onClick={(event) => {
                            closeMenu(event.currentTarget);
                            ask('move', [row.id]);
                          }}
                        >
                          {t('moveDots')}
                        </button>
                      ) : null}
                      {canDelete ? (
                        <button
                          type="button"
                          className={cn(menuItem, 'text-destructive')}
                          onClick={(event) => {
                            closeMenu(event.currentTarget);
                            ask('delete', [row.id]);
                          }}
                        >
                          {t('trash')}
                        </button>
                      ) : null}
                    </div>
                  </DetailsMenu>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {canUpload ? (
        <p className="mt-6 text-sm text-muted-foreground">{folder ? t('uploadInto', { folder }) : t('uploadLoose')}</p>
      ) : null}
    </>
  );

  return canUpload ? (
    <DropArea onFiles={uploads.add} hint={t('dropHint')} className="min-h-64">
      {body}
    </DropArea>
  ) : (
    <div>{body}</div>
  );
}
