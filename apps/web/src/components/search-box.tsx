import { getTranslations } from 'next-intl/server';

import { SearchShortcut } from '@/components/search-shortcut';
import { Input } from '@/components/ui/field';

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
        <Input
          id="site-search"
          type="search"
          name="q"
          placeholder={t('placeholder')}
          aria-keyshortcuts="Meta+K Control+K"
          className="h-8 pr-12 text-sm max-lg:h-10"
          maxLength={200}
        />
        <SearchShortcut />
      </div>
    </form>
  );
}
