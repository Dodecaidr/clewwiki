import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { signOutAction } from '@/app/actions';
import { CreateMenu } from '@/components/create-menu';
import { HeaderName, MenuSummary } from '@/components/header-nav';
import { Icon } from '@/components/icons';
import { LanguageSwitcher } from '@/components/language-switcher';
import { SearchBox } from '@/components/search-box';
import { SignInLink } from '@/components/sign-in-link';
import { Count, HelpLinks, ManageLinks, SiteLinks, getManageState } from '@/components/site-links';
import { SpacesMenu } from '@/components/spaces-menu';
import { ViewSwitcher } from '@/components/view-switcher';
import { DetailsMenu } from '@/components/ui/details-menu';
import { menuDivider, menuHeading, menuItem, menuPanel } from '@/components/ui/menu';
import { countUnread } from '@/lib/inbox/service';
import { initials } from '@/lib/people/initials';
import { personHref } from '@/lib/people/urls';
import { canWriteSpace, mayCreateSpaces } from '@/lib/roles';
import { getSessionContext, getSignedInUser } from '@/lib/session';
import { findSpaces } from '@/lib/spaces/visibility';
import { cn } from '@/lib/utils';
import type { Theme, Width } from '@/lib/view/prefs';

const topItem = 'flex h-11 shrink-0 cursor-pointer list-none items-center gap-1.5 whitespace-nowrap hover:underline underline-offset-4';
/** Shown while the bar has room for the words; below that the ☰ menu has them. */
const wideOnly = 'hidden @min-[69rem]:flex';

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
  const manage = session ? await getManageState(session) : { orgs: [], showOrgs: false, showStatus: false, pendingRequests: 0 };
  const { orgs, showOrgs, showStatus, pendingRequests } = manage;

  const menuSpaces = spaces.map((space) => ({ key: space.key, name: space.name, icon: space.icon }));
  const writable = session
    ? spaces.filter((space) => canWriteSpace(session, space.id)).map((space) => space.key)
    : [];

  return (
    <header className="site-header relative z-30 bg-bar text-white">
      <div className="@container px-6 max-sm:px-2">
        <nav aria-label={t('main')} className="flex min-h-15 items-center gap-4 text-sm font-medium @max-[17rem]:flex-wrap max-sm:gap-1">
          {session ? (
            <DetailsMenu className="relative shrink-0 @min-[69rem]:hidden">
              <MenuSummary label={t('menu')}>
                <Icon name="menu" className="size-5" />
              </MenuSummary>
              <div className={cn(menuPanel, 'left-0 w-72')}>
                <p className={menuHeading}>{t('spaces')}</p>
                {menuSpaces.slice(0, 6).map((space) => (
                  <Link key={space.key} href={`/spaces/${encodeURIComponent(space.key)}`} className={menuItem}>
                    {space.icon ? <span aria-hidden>{space.icon}</span> : null}
                    <span className="truncate">{space.name}</span>
                  </Link>
                ))}
                <div className={menuDivider} />
                <SiteLinks isAdmin={session?.role === 'admin'} showOrgs={showOrgs} showStatus={showStatus} pendingRequests={pendingRequests} />
              </div>
            </DetailsMenu>
          ) : null}
          <HeaderName spaces={menuSpaces} />
          {showOrgs && session ? (
            <DetailsMenu className="relative hidden min-w-0 shrink @min-[48rem]:block">
              <summary className={cn(topItem, 'min-w-0')}>
                <span className="max-w-24 truncate sm:max-w-40">{session.workspace.name}</span>
                <Icon name="down" className="size-3.5" />
              </summary>
              <div className={cn(menuPanel, 'left-0')}>
                {orgs.map((org) =>
                  org.workspaceId === session.workspaceId ? (
                    <span key={org.workspaceId} className={cn(menuItem, 'bg-secondary font-semibold')}>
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
              <SearchBox className="hidden min-w-32 max-w-[25rem] grow-[100] basis-0 @min-[40rem]:block" />
              <span className="flex-1" />
              <Link
                href="/search"
                aria-label={t('search')}
                className="flex size-11 shrink-0 items-center justify-center @min-[40rem]:hidden"
              >
                <Icon name="search" className="size-5" />
              </Link>
              <CreateMenu
                spaces={menuSpaces.filter((space) => writable.includes(space.key))}
                canCreateSpace={mayCreateSpaces(session)}
              />
              <Link href="/inbox" className={cn(topItem, 'relative max-sm:w-11 max-sm:justify-center')}>
                <span className="hidden @min-[40rem]:inline">{t('inbox')}</span>
                <Icon name="inbox" label={t('inbox')} className="size-5 @min-[40rem]:hidden" />
                <span className="contents max-sm:absolute max-sm:-right-0.5 max-sm:top-0.5 max-sm:block">
                  <Count value={unread} label={t('inboxUnread', { count: unread })} />
                </span>
              </Link>
              <Link href="/changes" className={cn(topItem, 'hidden @min-[80rem]:flex')}>
                {t('changes')}
              </Link>
              <Link href="/presence" className={cn(topItem, wideOnly)}>
                {t('presence')}
              </Link>
              <DetailsMenu className={cn('relative shrink-0', wideOnly)}>
                <summary className={topItem}>
                  {t('manage')}
                  <Count value={pendingRequests} label={t('accessRequests', { count: pendingRequests })} />
                  <Icon name="down" className="size-3.5" />
                </summary>
                <div className={cn(menuPanel, 'right-0 top-full')}><ManageLinks isAdmin={session?.role === 'admin'} showOrgs={showOrgs} showStatus={showStatus} pendingRequests={pendingRequests} /></div>
              </DetailsMenu>
              <DetailsMenu className={cn('relative shrink-0', wideOnly)}>
                <summary className={topItem}>
                  {t('help')} <Icon name="down" className="size-3.5" />
                </summary>
                <div className={cn(menuPanel, 'right-0 top-full')}><HelpLinks /></div>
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
                className="grid size-11 cursor-pointer list-none place-items-center"
              >
                <span aria-hidden className="grid size-8.5 place-items-center rounded-full bg-white text-xs font-bold text-[#0a0a0a]">
                  {initials(account.name)}
                </span>
              </summary>
              <div className={cn(menuPanel, 'right-0 w-72')}>
                <p className="truncate px-4 pt-3 font-semibold">{account.name}</p>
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
                <div className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
                  <span className="text-muted-foreground">{t('language')}</span>
                  <LanguageSwitcher />
                </div>
                <div className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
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
