'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';

import { closeMenu } from '@/components/confirm-action';
import { EditorDialog } from '@/components/editor/editor-dialog';
import { Icon } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { DetailsMenu } from '@/components/ui/details-menu';
import { Field, Input, Select } from '@/components/ui/field';
import { menuItem, menuPanel } from '@/components/ui/menu';
import { spaceFilesHref } from '@/lib/spaces/urls';
import { cn } from '@/lib/utils';

type Problem = 'folderTaken' | 'folderRefused' | 'folderGone' | 'folderFailed';

async function send(spaceKey: string, method: string, body: unknown, query = ''): Promise<Problem | null> {
  const status = await fetch(`/api/v1/spaces/${encodeURIComponent(spaceKey)}/folders${query}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }).then(
    (response) => (response.ok ? 200 : response.status),
    () => 0,
  );
  if (status === 200) return null;
  return status === 409 ? 'folderTaken' : status === 400 ? 'folderRefused' : status === 404 ? 'folderGone' : 'folderFailed';
}

const join = (...parts: string[]) => parts.filter((part) => part !== '').join('/');
const parentOf = (path: string) => path.split('/').slice(0, -1).join('/');
const nameOf = (path: string) => path.split('/').at(-1) ?? '';

/** One change to a folder, asked for in a dialog and refused in it when it cannot be done. */
function FolderDialog({
  title,
  description,
  submit,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  description?: string;
  submit: string;
  onClose: () => void;
  onSubmit: () => Promise<Problem | null>;
  children?: React.ReactNode;
}) {
  const t = useTranslations('files');
  const formId = useId();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  return (
    <EditorDialog
      open
      onClose={onClose}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button type="submit" form={formId} size="sm" disabled={busy}>
            {submit}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="grid gap-3 text-sm"
        onChange={() => setProblem(null)}
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          void onSubmit().then((result) => {
            setBusy(false);
            if (result === null) onClose();
            else setProblem(result);
          });
        }}
      >
        {children}
        {problem ? (
          <p role="alert" className="text-destructive">
            {t(problem)}
          </p>
        ) : null}
      </form>
    </EditorDialog>
  );
}

function NameField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const t = useTranslations('files');
  const id = useId();
  return (
    <Field label={t('newFolderName')} htmlFor={id}>
      <Input
        id={id}
        autoFocus
        required
        maxLength={200}
        // A slash would quietly make a folder in a folder.
        pattern="[^\/\\]*[^\/\\\s][^\/\\]*"
        title={t('folderRefused')}
        value={value}
        onFocus={(event) => event.target.select()}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  );
}

/** Makes a folder in `parent`; the dialog says where, whichever button opened it. */
export function NewFolder({ spaceKey, parent, compact = false }: { spaceKey: string; parent: string; compact?: boolean }) {
  const t = useTranslations('files');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  return (
    <>
      <Button
        variant={compact ? 'ghost' : 'outline'}
        size="sm"
        aria-label={compact ? t('newFolder') : undefined}
        title={compact ? t('newFolder') : undefined}
        className={compact ? 'size-7 p-0 text-base max-lg:size-11' : ''}
        onClick={() => {
          setName('');
          setOpen(true);
        }}
      >
        {compact ? <span aria-hidden>+</span> : t('newFolder')}
      </Button>
      {open ? (
        <FolderDialog
          title={t('newFolder')}
          description={t('folderIn', { place: [t('title'), ...parent.split('/').filter(Boolean)].join(' › ') })}
          submit={t('create')}
          onClose={() => setOpen(false)}
          onSubmit={async () => {
            const problem = await send(spaceKey, 'POST', { path: join(parent, name.trim()) });
            if (problem === null) {
              // To where the new folder is to be seen, if that is not here.
              router.push(spaceFilesHref(spaceKey, { folder: parent }));
              router.refresh();
            }
            return problem;
          }}
        >
          <NameField value={name} onChange={setName} />
        </FolderDialog>
      ) : null}
    </>
  );
}

/** Renaming, moving and deleting one folder. */
export function FolderMenu({
  spaceKey,
  path,
  files,
  folders,
  canDelete,
  open: isOpen,
}: {
  spaceKey: string;
  path: string;
  /** Files in it and below it. */
  files: number;
  folders: string[];
  canDelete: boolean;
  /** True on the folder's own page, which has to follow it. */
  open: boolean;
}) {
  const t = useTranslations('files');
  const router = useRouter();
  const [doing, setDoing] = useState<'rename' | 'move' | 'delete' | null>(null);
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const selectId = useId();
  const own = path.toLowerCase();
  const places = folders.filter((entry) => entry.toLowerCase() !== own && !entry.toLowerCase().startsWith(`${own}/`));
  const close = () => setDoing(null);

  async function change(send_: Promise<Problem | null>, next: string) {
    const problem = await send_;
    if (problem === null) {
      if (isOpen) router.replace(spaceFilesHref(spaceKey, { folder: next }));
      router.refresh();
    }
    return problem;
  }
  const ask = (what: 'rename' | 'move' | 'delete') => (event: React.MouseEvent<HTMLElement>) => {
    closeMenu(event.currentTarget);
    setName(nameOf(path));
    setTarget(parentOf(path));
    setDoing(what);
  };

  return (
    <>
      <DetailsMenu className="relative shrink-0">
        <summary
          aria-label={t('folderMenu', { name: nameOf(path) })}
          title={t('folderMenu', { name: nameOf(path) })}
          className={cn('flex cursor-pointer list-none items-center justify-center hover:bg-secondary max-lg:size-11', isOpen ? 'size-10 border border-foreground' : 'size-9')}
        >
          <Icon name="more" className="size-5" />
        </summary>
        <div className={cn(menuPanel, 'right-0')}>
          <button type="button" className={menuItem} onClick={ask('rename')}>
            {t('rename')}
          </button>
          <button type="button" className={menuItem} onClick={ask('move')}>
            {t('moveDots')}
          </button>
          {canDelete ? (
            <button type="button" className={cn(menuItem, 'text-destructive')} onClick={ask('delete')}>
              {t('trash')}
            </button>
          ) : null}
        </div>
      </DetailsMenu>
      {doing === 'rename' ? (
        <FolderDialog
          title={t('renameFolder', { name: nameOf(path) })}
          submit={t('save')}
          onClose={close}
          onSubmit={() => {
            const next = join(parentOf(path), name.trim());
            return change(send(spaceKey, 'PATCH', { path, to: next }), next);
          }}
        >
          <NameField value={name} onChange={setName} />
        </FolderDialog>
      ) : null}
      {doing === 'move' ? (
        <FolderDialog
          title={t('moveFolder', { name: nameOf(path) })}
          submit={t('moveHere')}
          onClose={close}
          onSubmit={() => {
            const next = join(target, nameOf(path));
            return change(next === path ? Promise.resolve(null) : send(spaceKey, 'PATCH', { path, to: next }), next);
          }}
        >
          <Field label={t('moveTo')} htmlFor={selectId}>
            <FolderSelect id={selectId} folders={places} value={target} onChange={setTarget} />
          </Field>
        </FolderDialog>
      ) : null}
      {doing === 'delete' ? (
        <FolderDialog
          title={t('deleteFolder', { name: nameOf(path) })}
          submit={t('trash')}
          onClose={close}
          onSubmit={() => change(send(spaceKey, 'DELETE', undefined, `?path=${encodeURIComponent(path)}`), parentOf(path))}
        >
          <p>{t('deleteFolderHint', { count: files })}</p>
        </FolderDialog>
      ) : null}
    </>
  );
}

/** A folder to choose among those there are, the top of the space first. */
export function FolderSelect({
  folders,
  value,
  onChange,
  ...props
}: {
  folders: string[];
  value: string;
  onChange: (folder: string) => void;
  id?: string;
  'aria-label'?: string;
}) {
  const t = useTranslations('files');
  // A folder keeps the case it was made in; a file may name it in another.
  const known = folders.find((entry) => entry.toLowerCase() === value.toLowerCase()) ?? value;
  return (
    <Select {...props} value={known} onChange={(event) => onChange(event.target.value)}>
      <option value="">{t('top')}</option>
      {folders.map((entry) => (
        <option key={entry} value={entry}>
          {`${'\u00a0\u00a0\u00a0'.repeat(entry.split('/').length)}${nameOf(entry)}`}
        </option>
      ))}
    </Select>
  );
}
