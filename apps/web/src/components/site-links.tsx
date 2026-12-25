import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { cache } from 'react';

import { menuDivider, menuHeading, menuItem } from '@/components/ui/menu';
import { countPendingAccessRequests } from '@/lib/orgs/access';
import type { SessionContext } from '@/lib/session';
import { isInstanceAdmin, listMembershipsForUser } from '@/lib/workspace';

/** A number in the accent: something waits. */
export function Count({ value, label }: { value: number; label: string }) {
  if (value === 0) return null;
  return (
    <span
      role="img"
      aria-label={label}
      className="inline-grid h-5 min-w-5 place-items-center rounded-full bg-destructive px-1 text-xs font-bold leading-none text-destructive-foreground"
    >
      {value > 99 ? '99+' : value}
    </span>
  );
}

const readManageState = cache(async (userId: string, workspaceId: string, isAdmin: boolean) => {
  const [orgs, instanceAdmin, pendingRequests] = await Promise.all([
    listMembershipsForUser(userId),
    isInstanceAdmin(userId),
    isAdmin ? countPendingAccessRequests(workspaceId) : Promise.resolve(0),
  ]);
  return { orgs, showOrgs: orgs.length > 1 || instanceAdmin, showStatus: instanceAdmin, pendingRequests };
});

/** What the "Manage" menu is made of; the bar and the space's column ask once between them. */
export function getManageState(session: SessionContext) {
  return readManageState(session.userId, session.workspace.id, session.role === 'admin');
}

interface ManageProps {
  showOrgs: boolean;
  /** Runs the server, not only an organization on it. */
  showStatus: boolean;
  pendingRequests: number;
  isAdmin: boolean;
}

export async function ManageLinks({ showOrgs, showStatus, pendingRequests, isAdmin }: ManageProps) {
  const t = await getTranslations('nav');
  return (
    <>
      <Link href="/settings/members" className={menuItem}>
        {t('members')}
        <Count value={pendingRequests} label={t('accessRequests', { count: pendingRequests })} />
      </Link>
      <Link href="/tokens" className={menuItem}>
        {t('tokens')}
      </Link>
      <Link href="/settings/trackers" className={menuItem}>
        {t('trackers')}
      </Link>
      {isAdmin ? (
        <Link href="/settings/audit" className={menuItem}>
          {t('audit')}
        </Link>
      ) : null}
      {isAdmin ? (
        // eslint-disable-next-line @next/next/no-html-link-for-pages -- a download: the endpoint answers with a file
        <a href="/api/v1/export?format=md&files=latest" className={menuItem} title={t('exportAllHint')}>
          {t('exportAll')}
        </a>
      ) : null}
      {showOrgs ? (
        <Link href="/orgs" className={menuItem}>
          {t('organizations')}
        </Link>
      ) : null}
      {showStatus ? (
        <Link href="/settings/status" className={menuItem}>
          {t('status')}
        </Link>
      ) : null}
    </>
  );
}

export async function HelpLinks() {
  const t = await getTranslations('nav');
  return (
    <>
      <Link href="/connect" className={menuItem}>
        {t('connect')}
      </Link>
      <Link href="/guide" className={menuItem}>
        {t('guide')}
      </Link>
      <Link href="/about" className={menuItem}>
        {t('about')}
      </Link>
    </>
  );
}

/** Everything in the bar that has no room on a narrow screen, as one list. */
export async function SiteLinks({ showOrgs, showStatus, pendingRequests, isAdmin }: ManageProps) {
  const t = await getTranslations('nav');
  return (
    <>
      <Link href="/" className={menuItem}>
        {t('allSpaces')}
      </Link>
      <Link href="/presence" className={menuItem}>
        {t('presence')}
      </Link>
      <Link href="/changes" className={menuItem}>
        {t('changes')}
      </Link>
      <div className={menuDivider} />
      <p className={menuHeading}>{t('manage')}</p>
      <ManageLinks showOrgs={showOrgs} showStatus={showStatus} pendingRequests={pendingRequests} isAdmin={isAdmin} />
      <div className={menuDivider} />
      <p className={menuHeading}>{t('help')}</p>
      <HelpLinks />
    </>
  );
}
