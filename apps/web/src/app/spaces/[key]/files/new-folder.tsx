'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/field';
import { spaceFilesHref } from '@/lib/spaces/urls';

/**
 * Opens a folder that is not there yet. A folder is where files are, so it
 * begins to exist with the first one put in it.
 */
export function NewFolder({ spaceKey, parent }: { spaceKey: string; parent: string }) {
  const t = useTranslations('files');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  if (!open) {
    return (
      <Button variant="outline" size="sm" className="max-lg:h-11" onClick={() => setOpen(true)}>
        {t('newFolder')}
      </Button>
    );
  }
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const folder = [parent, name.trim()].filter((part) => part !== '').join('/');
        if (name.trim() === '') return;
        setOpen(false);
        setName('');
        router.push(spaceFilesHref(spaceKey, { folder }));
      }}
    >
      <Input
        autoFocus
        value={name}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => event.key === 'Escape' && setOpen(false)}
        aria-label={t('newFolderName')}
        placeholder={t('newFolderName')}
        maxLength={100}
        className="w-48"
      />
      <Button type="submit" size="sm" className="max-lg:h-11">
        {t('newFolderOpen')}
      </Button>
    </form>
  );
}
