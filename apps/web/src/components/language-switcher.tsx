'use client';

import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useTransition } from 'react';

import { Select } from '@/components/ui/field';
import { setLocaleAction } from '@/i18n/actions';
import { htmlLang, locales } from '@/i18n/locale';
import { cn } from '@/lib/utils';

/**
 * The language of the interface, each named in itself. The choice is stored in a
 * cookie by a server action and the current route is re-rendered in place, so
 * the address never changes.
 */
export function LanguageSwitcher({ className }: { className?: string }) {
  const t = useTranslations('language');
  const current = useLocale();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <Select
      aria-label={t('label')}
      value={current}
      disabled={pending}
      onChange={(event) => {
        const chosen = event.target.value;
        startTransition(async () => {
          await setLocaleAction(chosen);
          router.refresh();
        });
      }}
      className={cn('w-auto shrink-0', className)}
    >
      {locales.map((locale) => (
        <option key={locale} value={locale} lang={htmlLang(locale)}>
          {t(locale)}
        </option>
      ))}
    </Select>
  );
}
