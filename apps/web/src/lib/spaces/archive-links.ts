import path from 'node:path';

/** Where each thing in an archive is, by what a page calls it. */
export interface ArchiveTargets {
  pages: ReadonlyMap<string, string>;
  images: ReadonlyMap<string, string>;
  /** By the file's address in the API. */
  files: Map<string, string>;
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
/** Fences, then inline code: what is written there is an example, not a link. */
const CODE = /((?:^|\n)[ \t>]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n[ \t>]*\2[`~]*[ \t]*(?=\n|$)|$)|(`+)(?!`)[^\n]*?[^`\n]\3(?!`))/;
/** A destination: after `](`, in a reference definition, or in an HTML attribute. */
const DESTINATION = /(\]\(\s*<?|^[ ]{0,3}\[[^\]\n]+\]:\s*<?|\b(?:src|href)=["'])([^\s)>"']+)/gim;
const PAGE = new RegExp(`^/(?:spaces/[^/]+/)?pages/(${UUID})$`, 'i');
const IMAGE = new RegExp(`^/api/v1/images/(${UUID})$`, 'i');

function relative(from: string, to: string): string {
  return path.posix
    .relative(path.posix.dirname(from), to)
    .split('/')
    .map((part) => encodeURIComponent(part).replace(/\(/g, '%28').replace(/\)/g, '%29'))
    .join('/');
}

/** The body with every link to something in the archive pointing into the archive, and to the rest of the wiki in full. */
export function linkWithinArchive(body: string, entry: string, targets: ArchiveTargets, origin?: string): string {
  const convert = (address: string): string => {
    const own = origin && address.startsWith(`${origin}/`) ? address.slice(origin.length) : address;
    if (!own.startsWith('/')) return address;
    const cut = own.search(/[?#]/);
    const plain = cut === -1 ? own : own.slice(0, cut);
    const rest = cut === -1 ? '' : own.slice(cut);
    const page = PAGE.exec(plain)?.[1];
    const image = IMAGE.exec(plain)?.[1];
    const target = page
      ? targets.pages.get(page.toLowerCase())
      : image
        ? targets.images.get(image.toLowerCase())
        : // An address of one version of a file is not the version in the archive.
          rest.includes('version=')
          ? undefined
          : targets.files.get(plain);
    // What stays on the wiki is given its whole address: from a folder on a disk
    // one that begins with a slash leads nowhere.
    if (target === undefined) return origin && !own.startsWith('//') ? origin + own : address;
    return `${relative(entry, target)}${rest.startsWith('#') ? rest : ''}`;
  };
  let out = '';
  let rest = body;
  for (let match = CODE.exec(rest); match; match = CODE.exec(rest)) {
    out += convertProse(rest.slice(0, match.index), convert) + match[0];
    rest = rest.slice(match.index + match[0].length);
  }
  return out + convertProse(rest, convert);
}

function convertProse(text: string, convert: (address: string) => string): string {
  return text.replace(DESTINATION, (_whole, before: string, address: string) => before + convert(address));
}
