import { isUnspaced } from '@clewwiki/content/scripts';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { LanguageSwitcher } from '@/components/language-switcher';
import { ViewSwitcher } from '@/components/view-switcher';
import { cn } from '@/lib/utils';
import { getViewPrefs } from '@/lib/view/server';

/** Lies on black in both themes, so it does not follow the theme's own red. */
const THREAD = '#ff6a52';

/**
 * Every screen somebody meets before they are in: what this is on the left,
 * one thing to do on the right. The site header is not drawn here, so the
 * language and the theme stand beside the form.
 */
export async function SignIn({ title, lead, children }: { title: string; lead?: ReactNode; children: ReactNode }) {
  const t = await getTranslations('home');
  const tc = await getTranslations('nav');
  const view = await getViewPrefs();
  return (
    <div className="sign-in grid lg:min-h-[calc(100dvh-3.25rem)] lg:grid-cols-2">
      <div className="flex flex-col justify-between gap-8 on-black bg-[#0a0a0a] text-white max-lg:px-6 max-lg:py-6 max-sm:px-5 lg:py-10">
        <div className="lg:px-10">
          <Link href="/" className="text-[clamp(2.875rem,9vw,7.75rem)] font-bold leading-[0.95] tracking-[-0.045em] max-lg:text-5xl">
            clewwiki
          </Link>
          <p className="mt-6 max-w-[32ch] text-xl leading-normal max-lg:mt-2 max-lg:text-base">{t('tagline')}</p>
        </div>
        <svg viewBox="0 0 720 340" aria-hidden className="block w-full max-lg:hidden">
          <path
            d="M0 40 H230 a50 50 0 0 1 50 50 V130 a50 50 0 0 0 50 50 H450 a50 50 0 0 1 50 50 V250 a50 50 0 0 0 50 50 H720"
            fill="none"
            stroke={THREAD}
            strokeWidth="4"
          />
          <circle cx="120" cy="40" r="13" fill="#0a0a0a" stroke={THREAD} strokeWidth="4" />
          <rect x="267" y="97" width="26" height="26" fill={THREAD} />
          <circle cx="400" cy="180" r="13" fill="#0a0a0a" stroke={THREAD} strokeWidth="4" />
          <rect x="597" y="287" width="26" height="26" fill={THREAD} />
        </svg>
        <p className="text-sm max-lg:hidden lg:px-10">
          <Link href="/about" className="tlink">
            {tc('about')}
          </Link>
        </p>
      </div>
      <div className="flex min-w-0 flex-col px-6 pb-12 pt-8 max-sm:px-5">
        <div className="flex flex-wrap justify-end gap-2">
          <ViewSwitcher theme={view.theme} />
          <LanguageSwitcher />
        </div>
        <div className="mx-auto my-6 flex w-full max-w-[25rem] flex-1 flex-col justify-center gap-6 [&_form_button[type=submit]]:min-h-12 [&_form_button[type=submit]]:w-full [&_form_button[type=submit]]:text-base">
          <h1 className={cn([...title].length <= (isUnspaced(title) ? 7 : 12) ? 'text-[3.5rem]' : 'text-4xl', 'font-bold leading-none tracking-[-0.03em] [overflow-wrap:break-word]')}>
            {title}
          </h1>
          {lead ? <div className="text-muted-foreground">{lead}</div> : null}
          {children}
        </div>
      </div>
    </div>
  );
}
