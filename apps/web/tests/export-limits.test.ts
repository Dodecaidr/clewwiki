import { describe, expect, it, vi } from 'vitest';

import type { FileRecord } from '@/lib/files/service';
import type { PageRecord } from '@/lib/pages/service';
import { exportOrganization } from '@/lib/spaces/export';
import type { OrganizationExportInput } from '@/lib/spaces/export';

/** An archive of several spaces at the limits of the format: it is finished, and says what is not in it. */

const when = new Date(0);
const page = (id: string, path: string, body = ''): PageRecord =>
  ({ id, path, title: id, body, kind: 'human', version: 1, contentHash: 'h', createdAt: when, updatedAt: when }) as unknown as PageRecord;
const file = (index: number, size: number): FileRecord => {
  const id = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
  return { id, pageId: null, folder: '', name: `${index}.bin`, latestVersion: 1, updatedAt: when, latest: { version: 1, byteSize: size, sha256: 'x' } } as unknown as FileRecord;
};

type Space = { key: string; pages: PageRecord[]; files?: FileRecord[]; bytes?: number };

async function archive(spaces: Space[], open: () => ReadableStream<Uint8Array> | null) {
  const input: OrganizationExportInput = {
    slug: 'x',
    origin: 'https://wiki.example.com',
    spaces: spaces.map(({ key }) => ({ id: key, key, name: key })),
    places: spaces.flatMap(({ key, pages, bytes }) =>
      pages.map((entry) => ({ id: entry.id, spaceKey: key, path: entry.path, bytes: bytes ?? entry.body.length })),
    ),
    load: async ({ key }) => {
      const space = spaces.find((entry) => entry.key === key)!;
      if (space.bytes) throw new Error('should not be linked to');
      return {
        pages: space.pages,
        images: async () => [],
        openImage: async () => null,
        files: { ofPage: async () => [], own: async () => space.files ?? [], open: async () => open() },
      };
    },
  };
  const parts: Uint8Array[] = [];
  let length = 0;
  for await (const part of exportOrganization(input).body as unknown as AsyncIterable<Uint8Array>) {
    length += part.length;
    parts.push(part);
  }
  const all = Buffer.concat(parts, length);
  const at = all.lastIndexOf('{\n  "organization"');
  const text = all.subarray(at).toString('utf8');
  return { all, entries: all.readUInt16LE(all.length - 12), list: JSON.parse(text.slice(0, text.indexOf('\n}\n') + 2)) };
}

const byte = () => new Response('x').body;

describe('the archive of an organization at its limits', () => {
  it('keeps the places of the lists and of the text of later spaces from the files of an earlier one', async () => {
    const many = Array.from({ length: 66_000 }, (_, index) => file(index, 1));
    const { all, entries, list } = await archive(
      [
        { key: 'A', pages: [page('a', '/a')], files: many },
        { key: 'B', pages: [page('b', '/b'), page('c', '/c')], files: many.slice(0, 3) },
      ],
      byte,
    );
    expect(entries).toBe(65_535);
    expect(list).toMatchObject({ spaces: [{ key: 'A', pages: 1 }, { key: 'B', pages: 2 }], left_out: [] });
    expect(all.includes('B/c.md')).toBe(true);
    expect(all.includes('the archive would pass')).toBe(true);
  }, 60_000);

  it('gives back the room of files that could not be read', async () => {
    const heavy = Array.from({ length: 3 }, (_, index) => file(index, 0x6000_0000));
    const { all } = await archive([{ key: 'A', pages: [], files: heavy }], () => null);
    expect(all.includes('the archive would pass')).toBe(false);
    expect(all.toString('latin1').match(/could not be read from the file store/g)).toHaveLength(3);
  });

  it('writes a link to a space that is not in the archive with the address of the wiki', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const id = '00000000-0000-4000-8000-000000000001';
    const { all, list } = await archive(
      [
        { key: 'A', pages: [page('a', '/a', `[l](/spaces/BIG/pages/${id})`)] },
        { key: 'BIG', pages: [page(id, '/foo')], bytes: 65 * 1024 * 1024 },
      ],
      byte,
    );
    expect(list.left_out).toMatchObject([{ key: 'BIG' }]);
    expect(all.includes(`https://wiki.example.com/spaces/BIG/pages/${id}`)).toBe(true);
    expect(all.includes('../BIG/foo.md')).toBe(false);
  });
});
