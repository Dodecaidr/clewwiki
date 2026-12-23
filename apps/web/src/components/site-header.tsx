import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { signOutAction } from '@/app/actions';
import { CreateMenu } from '@/components/create-menu';
import { LanguageSwitcher } from '@/components/language-switcher';
import { SearchBox } from '@/components/search-box';
import { SignInLink } from '@/components/sign-in-link';
import { SpacesMenu } from '@/components/spaces-menu';
import { ViewSwitcher } from '@/components/view-switcher';
import { DetailsMenu } from '@/components/ui/details-menu';
import { menuDivider, menuHeading, menuItem, menuPanel } from '@/components/ui/menu';
import { countUnread } from '@/lib/inbox/service';
import { countPendingAccessRequests } from '@/lib/orgs/access';
import { canWriteSpace, mayCreateSpaces } from '@/lib/roles';
import { personHref } from '@/lib/people/urls';
import { getSessionContext, getSignedInUser } from '@/lib/session';
import { findSpaces } from '@/lib/spaces/visibility';
import { isInstanceAdmin, listMembershipsForUser } from '@/lib/workspace';
import { shellWidthClass } from '@/lib/view/prefs';
import type { Theme, Width } from '@/lib/view/prefs';
import { cn } from '@/lib/utils';

const topItem =
  'flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-(--radius-base) px-2 hover:bg-secondary max-lg:h-10';
/** Shown while the bar has room for the words; below that the ☰ menu has them. */
const wideOnly = 'hidden @min-[66rem]:flex';

function Count({ value, label, tone }: { value: number; label: string; tone: 'plain' | 'warning' }) {
  if (value === 0) return null;
  return (
    <span
      role="img"
      aria-label={label}
      className={cn(
        'rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none text-background',
        tone === 'warning' ? 'bg-warning' : 'bg-foreground',
      )}
    >
      {value > 99 ? '99+' : value}
    </span>
  );
}

/** Two letters for the account button: the first ones of the first two words. */
function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return words.slice(0, 2).map((word) => [...word][0]?.toUpperCase() ?? '').join('') || '?';
}

export async function SiteHeader({ view }: { view: { theme: Theme; width: Width } }) {
  const t = await getTranslations('nav');
  const tc = await getTranslations('common');
  const session = await getSessionContext();
  // Signed in but in no organization yet: not a stranger, so no "Sign in",
  // which would only bring them back to the waiting page.
  const account = session ?? (await getSignedInUser());
  const spaces = session ? await findSpaces(session) : [];
  const unread = session
    ? await countUnread({
        workspaceId: session.workspace.id,
        actor: { type: 'user', id: session.userId },
        spaceIds: session.spaceIds,
      })
    : 0;
  const [orgs, instanceAdmin, pendingRequests] = session
    ? await Promise.all([
        listMembershipsForUser(session.userId),
        isInstanceAdmin(session.userId),
        session.role === 'admin' ? countPendingAccessRequests(session.workspace.id) : Promise.resolve(0),
      ])
    : [[], false, 0];
  // Only worth a menu when there is somewhere else to go.
  const showOrgs = session !== null && (orgs.length > 1 || instanceAdmin);

  const menuSpaces = spaces.map((space) => ({ key: space.key, name: space.name, icon: space.icon }));
  const writable = session
    ? spaces.filter((space) => canWriteSpace(session, space.id)).map((space) => space.key)
    : [];

  const manageLinks = (
    <>
      <Link href="/settings/members" className={menuItem}>
        {t('members')}
        <Count value={pendingRequests} label={t('accessRequests', { count: pendingRequests })} tone="warning" />
      </Link>
      <Link href="/tokens" className={menuItem}>
        {t('tokens')}
      </Link>
      <Link href="/settings/trackers" className={menuItem}>
        {t('trackers')}
      </Link>
      {showOrgs ? (
        <Link href="/orgs" className={menuItem}>
          {t('organizations')}
        </Link>
      ) : null}
    </>
  );
  const helpLinks = (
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

  return (
    <header className="relative z-30 border-b border-border">
      {/* The bar measures itself, not the window: the narrow page width leaves
          it less room than the screen would suggest. */}
      <div className={`mx-auto w-full ${shellWidthClass(view.width)} @container px-4 sm:px-6`}>
        <nav aria-label={t('main')} className="flex h-14 items-center gap-1 text-sm sm:gap-2">
          {session ? (
            <DetailsMenu className="relative shrink-0 @min-[66rem]:hidden">
              <summary
                aria-label={t('menu')}
                className="flex size-10 cursor-pointer list-none items-center justify-center rounded-(--radius-base) text-lg hover:bg-secondary"
              >
                <span aria-hidden>☰</span>
              </summary>
              <div className={cn(menuPanel, 'left-0 w-72')}>
                <p className={menuHeading}>{t('spaces')}</p>
                {menuSpaces.slice(0, 6).map((space) => (
                  <Link key={space.key} href={`/spaces/${encodeURIComponent(space.key)}`} className={menuItem}>
                    {space.icon ? <span aria-hidden>{space.icon}</span> : null}
                    <span className="truncate">{space.name}</span>
                  </Link>
                ))}
                <Link href="/" className={menuItem}>
                  {t('allSpaces')}
                </Link>
                <div className={menuDivider} />
                <Link href="/presence" className={menuItem}>
                  {t('presence')}
                </Link>
                <p className={menuHeading}>{t('manage')}</p>
                {manageLinks}
                <p className={menuHeading}>{t('help')}</p>
                {helpLinks}
              </div>
            </DetailsMenu>
          ) : null}
          <Link href="/" className="flex h-8 shrink-0 items-center px-1 font-semibold tracking-tight max-lg:h-10">
            clewwiki
          </Link>
          {showOrgs && session ? (
            <DetailsMenu className="relative min-w-0 shrink">
              <summary className={cn(topItem, 'min-w-0 cursor-pointer list-none font-medium')}>
                <span className="max-w-24 truncate sm:max-w-40">{session.workspace.name}</span>
                <span aria-hidden>▾</span>
              </summary>
              <div className={cn(menuPanel, 'left-0')}>
                {orgs.map((org) =>
                  org.workspaceId === session.workspaceId ? (
                    <span key={org.workspaceId} className={cn(menuItem, 'bg-secondary font-medium')}>
                      <span className="truncate">{org.name}</span>
                    </span>
                  ) : (
                    // A plain link to the organization's entrance: it switches
                    // and lands on its home without any script.
                    <a key={org.workspaceId} href={`/o/${org.slug}`} className={menuItem}>
                      <span className="truncate">{org.name}</span>
                    </a>
                  ),
                )}
                <div className={menuDivider} />
                <Link href="/orgs" className={menuItem}>
                  {t('organizations')}
                </Link>
              </div>
            </DetailsMenu>
          ) : null}

          {session ? (
            <>
              <div className={wideOnly}>
                <SpacesMenu spaces={menuSpaces} />
              </div>
              <SearchBox className="hidden min-w-32 max-w-xl flex-1 @min-[36rem]:block" />
              <span className="flex-1 @min-[36rem]:hidden" />
              <Link
                href="/search"
                aria-label={t('search')}
                className="flex size-10 shrink-0 items-center justify-center rounded-(--radius-base) hover:bg-secondary @min-[36rem]:hidden"
              >
                <svg aria-hidden viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.75">
                  <circle cx="9" cy="9" r="5.5" />
                  <path d="m13 13 4 4" strokeLinecap="round" />
                </svg>
              </Link>
              <CreateMenu
                spaces={menuSpaces.filter((space) => writable.includes(space.key))}
                canCreateSpace={mayCreateSpaces(session)}
              />
              <Link href="/inbox" className={topItem}>
                <span className="hidden @min-[36rem]:inline">{t('inbox')}</span>
                <svg
                  aria-label={t('inbox')}
                  role="img"
                  viewBox="0 0 20 20"
                  className="size-5 @min-[36rem]:hidden"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinejoin="round"
                >
                  <path d="M3 11.5 5.5 4h9L17 11.5V16H3zM3 11.5h4l1 2h4l1-2h4" />
                </svg>
                <Count value={unread} label={t('inboxUnread', { count: unread })} tone="plain" />
              </Link>
              <Link href="/presence" className={cn(topItem, wideOnly)}>
                {t('presence')}
              </Link>
              <DetailsMenu className={cn('relative shrink-0', wideOnly)}>
                <summary className={cn(topItem, 'cursor-pointer list-none')}>
                  {t('manage')}
                  <Count value={pendingRequests} label={t('accessRequests', { count: pendingRequests })} tone="warning" />
                  <span aria-hidden>▾</span>
                </summary>
                <div className={cn(menuPanel, 'right-0 top-full')}>{manageLinks}</div>
              </DetailsMenu>
              <DetailsMenu className={cn('relative shrink-0', wideOnly)}>
                <summary className={cn(topItem, 'cursor-pointer list-none')}>
                  {t('help')} <span aria-hidden>▾</span>
                </summary>
                <div className={cn(menuPanel, 'right-0 top-full')}>{helpLinks}</div>
              </DetailsMenu>
            </>
          ) : (
            <>
              <span className="flex-1" />
              <Link href="/about" className={topItem}>
                {t('about')}
              </Link>
            </>
          )}

          {account ? (
            <DetailsMenu className="relative shrink-0">
              <summary
                aria-label={t('accountMenu', { name: account.name })}
                title={account.name}
                className="flex size-8 cursor-pointer list-none items-center justify-center rounded-full border border-border bg-secondary text-xs font-semibold hover:border-foreground max-lg:size-10"
              >
                <span aria-hidden>{initials(account.name)}</span>
              </summary>
              <div className={cn(menuPanel, 'right-0 w-64')}>
                <p className="truncate px-2 pt-1 font-medium">{account.name}</p>
                {session ? (
                  <>
                    <Link href={personHref({ type: 'user', id: session.userId })} className={menuItem}>
                      {t('myWork')}
                    </Link>
                    <Link href="/settings/account" className={menuItem}>
                      {t('account')}
                    </Link>
                  </>
                ) : null}
                <div className={menuDivider} />
                <div className="flex items-center justify-between gap-2 px-2 py-1">
                  <span className="text-muted-foreground">{t('language')}</span>
                  <LanguageSwitcher />
                </div>
                <div className="flex items-center justify-between gap-2 px-2 py-1">
                  <span className="text-muted-foreground">{t('view')}</span>
                  <ViewSwitcher theme={view.theme} width={view.width} />
                </div>
                <div className={menuDivider} />
                <form action={signOutAction}>
                  <button type="submit" className={menuItem}>
                    {tc('signOut')}
                  </button>
                </form>
              </div>
            </DetailsMenu>
          ) : (
            <>
              <LanguageSwitcher />
              <span className="hidden sm:block">
                <ViewSwitcher theme={view.theme} width={view.width} />
              </span>
              <SignInLink label={t('signIn')} />
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
