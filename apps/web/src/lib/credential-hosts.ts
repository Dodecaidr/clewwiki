import 'server-only';

import { count } from 'drizzle-orm';
import { workspaces } from '@clewwiki/db';

import { getDatabase } from './db';
import { getTokenHosts } from './env';

/**
 * Where a credential of the instance may be sent, and for whom.
 *
 * A space or an organization *names* a variable; the operator owns its value.
 * An administrator who could also choose the address could have the token
 * delivered to a server of their own, or use another organization's token. So
 * the address is the operator's to allow, in `CLEWWIKI_TOKEN_HOSTS`:
 *
 *     CLEWWIKI_GIT_TOKEN=git.corp.example@docs, CLEWWIKI_TRACKER_TOKEN_JIRA=jira.corp.example
 *
 * `@docs` is the organization's short name. Without it an entry holds only
 * while the instance has a single organization: with several, whose token it is
 * has to be said.
 *
 * A variable with no entry may still go to the public services below, where the
 * receiving end is the service itself, again only with a single organization.
 */

const PUBLIC_GIT_HOSTS = new Set(['github.com', 'gitlab.com', 'bitbucket.org', 'codeberg.org']);
const PUBLIC_TRACKER_SUFFIXES = ['.atlassian.net', '.youtrack.cloud', '.myjetbrains.com'];

export interface CredentialHost {
  variable: string;
  host: string;
  organization: string | null;
}

const ENTRY = /^([A-Z0-9_]+)=([a-z0-9.-]+(?::\d{1,5})?|\[[0-9a-f:]+\](?::\d{1,5})?)(?:@([a-z0-9-]+))?$/i;

/** Entries that do not parse are dropped: a typo closes the door rather than opening it. */
export function parseCredentialHosts(value: string): CredentialHost[] {
  return value.split(/[\s,]+/).flatMap((entry) => {
    const match = ENTRY.exec(entry);
    if (!match?.[1] || !match[2]) return [];
    return [{ variable: match[1], host: match[2].toLowerCase(), organization: match[3]?.toLowerCase() ?? null }];
  });
}

export interface CredentialUse {
  variable: string;
  /** The address the credential would be sent to. */
  url: string;
  organization: string;
  /** Whether this is the only organization of the instance. */
  soleOrganization: boolean;
}

export function isCredentialUseAllowed(use: CredentialUse, entries: CredentialHost[]): boolean {
  let url: URL;
  try {
    url = new URL(use.url);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;

  const own = entries.filter((entry) => entry.variable === use.variable);
  if (own.length > 0) {
    return own.some(
      (entry) =>
        entry.host === url.host &&
        (entry.organization === null ? use.soleOrganization : entry.organization === use.organization.toLowerCase()),
    );
  }
  if (!use.soleOrganization) return false;
  return use.variable.startsWith('CLEWWIKI_GIT_TOKEN')
    ? PUBLIC_GIT_HOSTS.has(url.host)
    : PUBLIC_TRACKER_SUFFIXES.some((suffix) => url.host.endsWith(suffix));
}

export async function mayUseCredential(variable: string, url: string, organization: string): Promise<boolean> {
  const [row] = await getDatabase().select({ total: count() }).from(workspaces);
  const allowed = isCredentialUseAllowed(
    { variable, url, organization, soleOrganization: (row?.total ?? 0) <= 1 },
    parseCredentialHosts(getTokenHosts()),
  );
  if (!allowed) {
    console.warn(
      `[credentials] ${variable} is not sent to ${URL.canParse(url) ? new URL(url).host : 'an invalid address'} for organization "${organization}": no entry in CLEWWIKI_TOKEN_HOSTS allows it`,
    );
  }
  return allowed;
}
