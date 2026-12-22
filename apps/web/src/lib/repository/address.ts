import 'server-only';

import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

import { isAddressAllowed, toPrivateHosts } from '@clewwiki/import/address';

import { getGitPrivateHosts } from '../env';

export interface RemoteHost {
  hostname: string;
  port: number;
}

export type ResolveHost = (hostname: string) => Promise<Array<{ address: string }>>;

const DEFAULT_PORTS: Record<string, number> = { 'https:': 443, 'http:': 80, 'ssh:': 22 };

/** The machine a repository URL names, or null for `file://`, which names none. */
export function remoteHost(value: string): RemoteHost | null {
  const scp = /^[^@/\s]+@([^:/\s]+):/.exec(value);
  if (scp?.[1] && !value.includes('://')) return { hostname: scp[1], port: 22 };
  const url = new URL(value);
  if (url.protocol === 'file:') return null;
  return {
    hostname: url.hostname.replace(/^\[|\]$/g, ''),
    port: url.port === '' ? (DEFAULT_PORTS[url.protocol] ?? 0) : Number(url.port),
  };
}

/**
 * Resolves the host of a repository and refuses one the server should not be
 * sent to: the rule imports and trackers follow. Public addresses, or a private
 * network's when the operator listed the host in `GIT_PRIVATE_HOSTS`; never the
 * loopback or link-local.
 *
 * Returns the addresses that were checked, for git to connect to exactly those
 * (`http.curloptResolve`) rather than look the name up again. Null when refused.
 */
export async function resolveRemote(
  remote: RemoteHost,
  resolve: ResolveHost = (hostname) => lookup(hostname, { all: true, verbatim: true }),
): Promise<string[] | null> {
  const privateHosts = toPrivateHosts(getGitPrivateHosts());
  const addresses = isIP(remote.hostname)
    ? [remote.hostname]
    : (await resolve(remote.hostname)).map((entry) => entry.address);
  if (addresses.length === 0) return null;
  return addresses.every((address) => isAddressAllowed(remote.hostname, address, privateHosts)) ? addresses : null;
}
