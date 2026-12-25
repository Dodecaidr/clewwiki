import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { TimeZoneSync } from '@/components/time-zone-sync';
import { shellWidthClass } from '@/lib/view/prefs';
import { htmlLang } from '@/i18n/locale';
import { getViewPrefs } from '@/lib/view/server';

import './globals.css';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta');
  return {
    title: {
      default: 'clewwiki',
      template: '%s — clewwiki',
    },
    description: t('description'),
    // A self-hosted instance is not public content; keep it out of indexes even
    // when an operator exposes it to the internet.
    robots: { index: false, follow: false },
  };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();
  const t = await getTranslations('common');
  const view = await getViewPrefs();
  const shell = shellWidthClass(view.width);

  return (
    <html lang={htmlLang(locale)} data-theme={view.theme}>
      <body className="flex min-h-dvh flex-col">
        <NextIntlClientProvider>
          <a href="#content" className="skip-link">
            {t('skip')}
          </a>
          <TimeZoneSync />
          <SiteHeader view={view} />
          <main id="content" tabIndex={-1} className={`outline-none screen ${shell} flex-1`}>
            {children}
          </main>
          <SiteFooter />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
