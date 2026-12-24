/**
 * Which addresses an import may talk to. Shared by the check made before a
 * request and by the one made as the socket connects.
 */

import { isIP } from 'node:net';

function ipv4Octets(address: string): number[] | null {
  const parts = address.split('.');
  if (parts.length !== 4) return null;
  const octets = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : NaN));
  return octets.every((octet) => Number.isInteger(octet) && octet <= 255) ? octets : null;
}

/** The eight groups of an IPv6 address `isIP` has accepted. */
function ipv6Groups(address: string): number[] {
  const bare = (address.split('%')[0] ?? '').replace(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/, (_all, a, b, c, d) =>
    [(Number(a) << 8) | Number(b), (Number(c) << 8) | Number(d)].map((group) => group.toString(16)).join(':'),
  );
  const [head = '', tail] = bare.split('::');
  const parse = (part: string) => (part === '' ? [] : part.split(':').map((group) => Number.parseInt(group, 16)));
  const start = parse(head);
  const end = tail === undefined ? [] : parse(tail);
  return [...start, ...Array<number>(8 - start.length - end.length).fill(0), ...end];
}

/**
 * The IPv4 address an IPv6 one leads to, in whichever notation it was written:
 * mapped and compatible addresses, NAT64 and 6to4.
 */
function embeddedIpv4(address: string): string | null {
  const groups = ipv6Groups(address);
  const dotted = (high = 0, low = 0) => [high >> 8, high & 255, low >> 8, low & 255].join('.');
  const zeros = (from: number, to: number) => groups.slice(from, to).every((group) => group === 0);
  if (groups[0] === 0x2002) return dotted(groups[1], groups[2]);
  const last = dotted(groups[6], groups[7]);
  if (zeros(0, 5) && groups[5] === 0xffff) return last;
  if (zeros(0, 6)) return last;
  if (groups[0] === 0x64 && groups[1] === 0xff9b && zeros(2, 6)) return last;
  return null;
}

/**
 * What an operator may open up, and what nobody may.
 *
 * A Confluence on Server or Data Center usually lives on a private network, so
 * "public addresses only" would make it unreachable by design. The answer is
 * not to drop the rule but to split it. `private` is the ranges a company
 * network is built from — RFC 1918, carrier-grade NAT, IPv6 unique local — and
 * a host name resolving there is reachable when, and only when, the operator of
 * this instance has listed that host name. `forbidden` is everything that is
 * never a wiki: the loopback (this container), link-local (where cloud metadata
 * lives), unspecified, multicast and reserved space. No setting reaches those.
 */
export type AddressClass = 'public' | 'private' | 'forbidden';

export function classifyAddress(address: string): AddressClass {
  if (!isNonPublicAddress(address)) return 'public';
  const version = isIP(address);
  if (version === 4) {
    const octets = ipv4Octets(address);
    if (!octets) return 'forbidden';
    const [a, b] = octets as [number, number, number, number];
    const isPrivate =
      a === 10 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127);
    return isPrivate ? 'private' : 'forbidden';
  }
  if (version === 6) {
    const lower = address.toLowerCase().split('%')[0] ?? '';
    const embedded = embeddedIpv4(lower);
    if (embedded !== null) return classifyAddress(embedded);
    return /^f[cd]/.test(lower) ? 'private' : 'forbidden';
  }
  return 'forbidden';
}

/** Host names an operator has opened to imports, compared without case. */
export type PrivateHosts = ReadonlySet<string>;

export const NO_PRIVATE_HOSTS: PrivateHosts = new Set<string>();

export function toPrivateHosts(names: Iterable<string> | undefined): PrivateHosts {
  const hosts = new Set<string>();
  for (const name of names ?? []) {
    const bare = name.trim().toLowerCase().replace(/^\[|\]$/g, '');
    if (bare !== '') hosts.add(bare);
  }
  return hosts;
}

/**
 * Whether a connection to `address`, reached through `hostname`, may be made.
 * Public always; private only for a listed host name; forbidden never.
 */
export function isAddressAllowed(hostname: string, address: string, privateHosts: PrivateHosts): boolean {
  const kind = classifyAddress(address);
  if (kind === 'public') return true;
  if (kind === 'forbidden') return false;
  return privateHosts.has(hostname.trim().toLowerCase().replace(/^\[|\]$/g, ''));
}

/**
 * True for an address a request from this process has no business reaching on
 * behalf of something a person typed: unspecified, loopback, private,
 * carrier-grade NAT, link-local (which is where cloud metadata lives),
 * multicast, reserved, and the IPv6 equivalents, including an IPv4 address
 * wrapped in IPv6.
 */
export function isNonPublicAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    const octets = ipv4Octets(address);
    if (!octets) return true;
    const [a, b] = octets as [number, number, number, number];
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  if (version === 6) {
    const lower = address.toLowerCase().split('%')[0] ?? '';
    // `::` and `::1` are 0.0.0.0 and 0.0.0.1 here, which are refused as well.
    const embedded = embeddedIpv4(lower);
    if (embedded !== null) return isNonPublicAddress(embedded);
    // NAT64 a network runs for itself, unique local, link-local, multicast.
    return /^(?:64:ff9b:1:|f[cd]|fe[89ab]|ff)/.test(lower);
  }
  return true;
}
