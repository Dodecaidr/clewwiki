/**
 * Sends pictures and files to the wiki from the editor.
 *
 * The body of the request is the file itself. For a picture its declared type
 * is one of the four the server accepts, which is also what makes the request
 * one a cross-origin page cannot forge; what the picture *is* gets decided on
 * the server, from its bytes.
 */

export const UPLOADABLE_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const;

export type UploadError = 'type' | 'tooLarge' | 'rateLimited' | 'off' | 'full' | 'generic';

export function isUploadableImage(file: { type: string }): boolean {
  return (UPLOADABLE_IMAGE_TYPES as readonly string[]).includes(file.type);
}

/** The files in a paste or a drop. */
export function filesOf(transfer: DataTransfer | null | undefined): File[] {
  return transfer ? [...transfer.files] : [];
}

/** Where a page's pictures and files go; a page not made yet keeps them in its space. */
export interface UploadPlace {
  spaceKey: string;
  pageId?: string;
}

export interface Upload {
  done: Promise<UploadResult>;
  cancel: () => void;
}

export type UploadResult = { ok: true; url: string } | { ok: false; error: UploadError | 'cancelled' };

const home = (place: UploadPlace): string =>
  place.pageId ? `/api/v1/pages/${place.pageId}` : `/api/v1/spaces/${encodeURIComponent(place.spaceKey)}`;

function errorOf(status: number): UploadError {
  switch (status) {
    case 413:
      return 'tooLarge';
    case 429:
      return 'rateLimited';
    case 403:
      return 'off';
    case 409:
      return 'full';
    case 400:
      return 'type';
    default:
      return 'generic';
  }
}

/** Sends the bytes, saying how far it has got; `fetch` does not say. */
function send(method: 'POST' | 'PUT', address: string, file: File, type: string, onProgress: (percent: number) => void): Upload {
  const request = new XMLHttpRequest();
  const done = new Promise<UploadResult>((resolve) => {
    request.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress(Math.min(99, Math.floor((event.loaded / event.total) * 100)));
    };
    request.onabort = () => resolve({ ok: false, error: 'cancelled' });
    request.onerror = () => resolve({ ok: false, error: 'generic' });
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        try {
          const { url } = JSON.parse(request.responseText) as { url?: unknown };
          if (typeof url === 'string') return resolve({ ok: true, url });
        } catch {
          /* falls through to the generic error */
        }
        return resolve({ ok: false, error: 'generic' });
      }
      resolve({ ok: false, error: errorOf(request.status) });
    };
  });
  request.open(method, address);
  request.setRequestHeader('Content-Type', type);
  request.send(file);
  return { done, cancel: () => request.abort() };
}

/** `report.pdf` as `report-2.pdf` where the first is taken: a new file, not a new version of somebody's old one. */
export function freeName(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map((entry) => entry.toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  const [, base = name, extension = ''] = /^(.+?)(\.[^.]+)?$/.exec(name) ?? [];
  for (let number = 2; ; number += 1) {
    const next = `${base}-${number}${extension}`;
    if (!used.has(next.toLowerCase())) return next;
  }
}

async function sendFile(place: UploadPlace, file: File, onProgress: (percent: number) => void, hold: (upload: Upload) => void): Promise<UploadResult> {
  const list = `${home(place)}/files${place.pageId ? '' : `?folder=&limit=200&q=${encodeURIComponent(file.name.replace(/\.[^.]+$/, ''))}`}`;
  try {
    const response = await fetch(list);
    if (!response.ok) return { ok: false, error: errorOf(response.status) };
    const { files } = (await response.json()) as { files: Array<{ name: string }> };
    const name = freeName(file.name, files.map((entry) => entry.name));
    const upload = send('PUT', `${home(place)}/files/${encodeURIComponent(name)}`, file, file.type || 'application/octet-stream', onProgress);
    hold(upload);
    return await upload.done;
  } catch {
    return { ok: false, error: 'generic' };
  }
}

export function startUpload(place: UploadPlace, kind: 'image' | 'file', file: File, onProgress: (percent: number) => void): Upload {
  if (kind === 'image') {
    if (!isUploadableImage(file)) return { done: Promise.resolve({ ok: false, error: 'type' }), cancel: () => undefined };
    return send('POST', `${home(place)}/images`, file, file.type, onProgress);
  }
  let held: Upload | null = null;
  let cancelled = false;
  return {
    done: sendFile(place, file, onProgress, (upload) => {
      held = upload;
      if (cancelled) upload.cancel();
    }),
    cancel: () => {
      cancelled = true;
      held?.cancel();
    },
  };
}
