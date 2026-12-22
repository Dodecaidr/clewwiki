'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { DragEvent, ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type UploadProblem = 'errorTooLarge' | 'errorFull' | 'errorOff' | 'errorName' | 'errorGeneric';

export interface UploadItem {
  key: number;
  name: string;
  /** From 0 to 1; `null` until its turn comes. */
  progress: number | null;
  state: 'waiting' | 'sending' | 'done' | 'failed' | 'stopped';
  problem?: UploadProblem;
}

function problemOf(status: number): UploadProblem {
  if (status === 413) return 'errorTooLarge';
  if (status === 409) return 'errorFull';
  if (status === 403) return 'errorOff';
  if (status === 400) return 'errorName';
  return 'errorGeneric';
}

let nextKey = 0;

/**
 * Sends files one after another and says how far each has got. One that fails
 * does not hold up the rest. `XMLHttpRequest`, because `fetch` cannot tell how
 * much of a body has been sent.
 */
export function useUploads(addressOf: (name: string) => string) {
  const router = useRouter();
  const [items, setItems] = useState<UploadItem[]>([]);
  const queue = useRef<Array<{ key: number; file: File; address: string }>>([]);
  const current = useRef<{ key: number; request: XMLHttpRequest } | null>(null);

  const change = useCallback((key: number, next: Partial<UploadItem>) => {
    setItems((list) => list.map((item) => (item.key === key ? { ...item, ...next } : item)));
  }, []);

  const drain = useCallback(async () => {
    if (current.current) return;
    for (let next = queue.current.shift(); next; next = queue.current.shift()) {
      const { key, file, address } = next;
      const request = new XMLHttpRequest();
      current.current = { key, request };
      change(key, { state: 'sending', progress: 0 });
      const result = await new Promise<Partial<UploadItem>>((resolve) => {
        request.upload.onprogress = (event) => {
          if (event.lengthComputable) change(key, { progress: event.loaded / event.total });
        };
        request.onload = () =>
          resolve(
            request.status >= 200 && request.status < 300
              ? { state: 'done', progress: 1 }
              : { state: 'failed', problem: problemOf(request.status) },
          );
        request.onerror = () => resolve({ state: 'failed', problem: 'errorGeneric' });
        request.onabort = () => resolve({ state: 'stopped' });
        request.open('PUT', address);
        request.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
        request.send(file);
      });
      current.current = null;
      change(key, result);
    }
    router.refresh();
  }, [change, router]);

  const add = useCallback(
    (files: Iterable<File>) => {
      const added = [...files].map((file) => ({ key: (nextKey += 1), file, address: addressOf(file.name) }));
      if (added.length === 0) return;
      queue.current.push(...added);
      setItems((list) => [
        // What went through before is on the page by now; what did not stays to be read.
        ...list.filter((item) => item.state !== 'done'),
        ...added.map(({ key, file }) => ({ key, name: file.name, progress: null, state: 'waiting' as const })),
      ]);
      void drain();
    },
    [addressOf, drain],
  );

  const stop = useCallback(
    (key: number) => {
      if (current.current?.key === key) {
        current.current.request.abort();
        return;
      }
      queue.current = queue.current.filter((entry) => entry.key !== key);
      change(key, { state: 'stopped' });
    },
    [change],
  );

  const busy = items.some((item) => item.state === 'waiting' || item.state === 'sending');
  useEffect(() => {
    if (!busy) return;
    // Leaving would cut the upload off; the browser asks first.
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);

  return { items, busy, add, stop };
}

export function UploadList({ items, onStop }: { items: UploadItem[]; onStop: (key: number) => void }) {
  const t = useTranslations('files');
  const tf = useTranslations('pageFiles');
  if (items.length === 0) return null;
  const left = items.filter((item) => item.state === 'waiting' || item.state === 'sending').length;
  return (
    <div className="grid gap-2">
      <p role="status" className="text-xs text-muted-foreground">
        {left > 0 ? t('uploadLeft', { count: left }) : t('uploadFinished')}
      </p>
      <ul className="grid gap-2 text-sm">
        {items.map((item) => {
          const percent = Math.round((item.progress ?? 0) * 100);
          return (
            <li key={item.key} className="grid gap-1">
              <div className="flex items-center gap-3">
                <span className="min-w-0 flex-1 truncate">{item.name}</span>
                {item.state === 'sending' ? <span className="text-xs tabular-nums text-muted-foreground">{`${percent}%`}</span> : null}
                {item.state === 'waiting' ? <span className="text-xs text-muted-foreground">{t('uploadWaiting')}</span> : null}
                {item.state === 'done' ? <span className="text-xs text-muted-foreground">{t('uploadDone')}</span> : null}
                {item.state === 'stopped' ? <span className="text-xs text-muted-foreground">{t('uploadStopped')}</span> : null}
                {item.state === 'waiting' || item.state === 'sending' ? (
                  <button
                    type="button"
                    onClick={() => onStop(item.key)}
                    aria-label={t('uploadStopLabel', { name: item.name })}
                    className="min-h-6 shrink-0 text-xs underline underline-offset-2 max-lg:min-h-11"
                  >
                    {t('uploadStop')}
                  </button>
                ) : null}
              </div>
              {item.state === 'sending' ? (
                <progress value={percent} max={100} aria-label={item.name} className="h-1.5 w-full accent-(--primary)" />
              ) : null}
              {item.state === 'failed' ? (
                <p role="alert" className="text-xs text-destructive">
                  {tf(item.problem ?? 'errorGeneric')}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Takes files dropped on it, and marks itself while they are held over it. */
export function DropArea({
  onFiles,
  hint,
  className,
  children,
}: {
  onFiles: (files: File[]) => void;
  hint: string;
  className?: string;
  children: ReactNode;
}) {
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  const carriesFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');
  return (
    <div
      className={cn('relative', className)}
      onDragEnter={(event) => {
        if (!carriesFiles(event)) return;
        depth.current += 1;
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!carriesFiles(event)) return;
        depth.current -= 1;
        if (depth.current <= 0) setOver(false);
      }}
      onDragOver={(event) => {
        if (carriesFiles(event)) event.preventDefault();
      }}
      onDrop={(event) => {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        depth.current = 0;
        setOver(false);
        // A folder arrives as an entry with no type and cannot be read as a file.
        const files = [...event.dataTransfer.items]
          .filter((item) => item.kind === 'file' && item.webkitGetAsEntry()?.isDirectory !== true)
          .flatMap((item) => item.getAsFile() ?? []);
        onFiles(files);
      }}
    >
      {children}
      {over ? (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-(--radius-base) border-2 border-dashed border-primary bg-background/90 text-sm font-medium">
          {hint}
        </div>
      ) : null}
    </div>
  );
}

/** A button that opens the browser's file picker. */
export function PickFiles({
  label,
  onFiles,
  multiple = true,
  variant,
}: {
  label: string;
  onFiles: (files: File[]) => void;
  multiple?: boolean;
  variant?: 'primary' | 'outline';
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <span>
      <input
        ref={input}
        type="file"
        multiple={multiple}
        tabIndex={-1}
        aria-hidden
        className="sr-only"
        onChange={(event) => {
          onFiles([...(event.target.files ?? [])]);
          event.target.value = '';
        }}
      />
      <Button variant={variant} className="max-lg:h-11" onClick={() => input.current?.click()}>
        {label}
      </Button>
    </span>
  );
}
