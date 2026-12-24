import { getTranslations } from 'next-intl/server';

import { SearchShortcut } from '@/components/search-shortcut';
import { Icon } from '@/components/icons';

/**
 * The search box in the top bar.
 *
 * A plain GET form: the results page is a URL, so a search can be linked,
 * bookmarked and reloaded, and the box works before any JavaScript arrives.
 */
export async function SearchBox({ className }: { className?: string }) {
  const t = await getTranslations('search');

  return (
    <form action="/search" method="get" role="search" className={className}>
      <div className="relative">
        <label htmlFor="site-search" className="sr-only">
          {t('label')}
        </label>
        <Icon name="search" className="pointer-events-none absolute left-3.5 top-3" />
        <input
          id="site-search"
          type="search"
          name="q"
          placeholder={t('placeholder')}
          aria-keyshortcuts="Meta+K Control+K"
          className="h-10 w-full border border-white/45 bg-transparent text-ellipsis pl-10 pr-3 text-sm lg:pr-14 text-white placeholder:text-white/80 hover:border-white"
          maxLength={200}
        />
        <SearchShortcut />
      </div>
    </form>
  );
}
