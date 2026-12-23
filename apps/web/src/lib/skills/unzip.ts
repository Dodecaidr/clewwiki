import { inflateRawSync } from 'node:zlib';

import { crc32, isSafeZipName } from '../spaces/zip';

/**
 * Reads a small ZIP that somebody uploaded, trusting nothing in it.
 *
 * Sizes, names and checksums are the archive's own claims. The central
 * directory is what is read; every entry is inflated under a ceiling, so an
 * archive that unpacks to gigabytes stops at the limit; and what an unzip tool
 * would write outside its folder — `..`, an absolute path, a link — is refused
 * rather than cleaned up, because an honest archive has none of it.
 */

export interface UnzipLimits {
  entries: number;
  entryBytes: number;
  totalBytes: number;
}

export type UnzipFailure = 'not_zip' | 'unsupported' | 'encrypted' | 'unsafe_path' | 'link' | 'too_many' | 'too_large' | 'damaged';

export class UnzipError extends Error {
  readonly reason: UnzipFailure;
  readonly entry: string | null;
  constructor(reason: UnzipFailure, entry: string | null = null) {
    super(entry === null ? reason : `${reason}: ${entry}`);
    this.reason = reason;
    this.entry = entry;
  }
}

export interface UnzippedFile {
  path: string;
  data: Uint8Array;
}

const END = 0x0605_4b50;
const CENTRAL = 0x0201_4b50;
const LOCAL = 0x0403_4b50;
const ENCRYPTED = 0x0001;
const SYMLINK = 0xa000;

export function unzip(bytes: Uint8Array, limits: UnzipLimits): UnzippedFile[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 0xffff); at -= 1) {
    if (view.getUint32(at, true) === END) {
      end = at;
      break;
    }
  }
  if (end < 0) throw new UnzipError('not_zip');

  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  if (count === 0xffff || at === 0xffff_ffff) throw new UnzipError('unsupported');
  // Folders are entries too, and are dropped below; the real limit is on files.
  if (count > limits.entries * 4) throw new UnzipError('too_many');

  const decoder = new TextDecoder('utf-8', { fatal: true });
  const files: UnzippedFile[] = [];
  const seen = new Set<string>();
  let total = 0;
  try {
    for (let index = 0; index < count; index += 1) {
      if (view.getUint32(at, true) !== CENTRAL) throw new UnzipError('damaged');
      const flags = view.getUint16(at + 8, true);
      const method = view.getUint16(at + 10, true);
      const crc = view.getUint32(at + 16, true);
      const packed = view.getUint32(at + 20, true);
      const size = view.getUint32(at + 24, true);
      const nameLength = view.getUint16(at + 28, true);
      const mode = view.getUint32(at + 38, true) >>> 16;
      const local = view.getUint32(at + 42, true);
      let name: string;
      try {
        name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
      } catch {
        throw new UnzipError('unsafe_path');
      }
      at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);

      const folder = name.endsWith('/');
      if (!isSafeZipName(folder ? name.slice(0, -1) : name) || /[\p{Cc}\p{Cf}:]/u.test(name)) {
        throw new UnzipError('unsafe_path', name);
      }
      if (folder) continue;
      // What macOS and editors leave beside the files.
      if (name.startsWith('__MACOSX/') || /(^|\/)(\.DS_Store|Thumbs\.db)$/.test(name)) continue;
      if ((mode & 0xf000) === SYMLINK) throw new UnzipError('link', name);
      if ((flags & ENCRYPTED) !== 0) throw new UnzipError('encrypted', name);
      if (method !== 0 && method !== 8) throw new UnzipError('unsupported', name);
      if (files.length >= limits.entries) throw new UnzipError('too_many');
      if (size > limits.entryBytes) throw new UnzipError('too_large', name);
      total += size;
      if (total > limits.totalBytes) throw new UnzipError('too_large');
      // Two names one disk would treat as one file.
      const key = name.normalize('NFC').toLowerCase();
      if (seen.has(key)) throw new UnzipError('unsafe_path', name);
      seen.add(key);

      if (view.getUint32(local, true) !== LOCAL) throw new UnzipError('damaged', name);
      const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      if (from + packed > bytes.length) throw new UnzipError('damaged', name);
      const raw = bytes.subarray(from, from + packed);
      let data: Uint8Array;
      try {
        data = method === 0 ? new Uint8Array(raw) : new Uint8Array(inflateRawSync(raw, { maxOutputLength: Math.max(size, 1) }));
      } catch {
        throw new UnzipError('damaged', name);
      }
      if (data.length !== size || crc32(data) !== crc) throw new UnzipError('damaged', name);
      files.push({ path: name, data });
    }
  } catch (error) {
    // A header that points past the end of the file.
    if (error instanceof RangeError) throw new UnzipError('damaged');
    throw error;
  }
  return files;
}
