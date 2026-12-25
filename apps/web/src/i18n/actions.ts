'use server';

import { cookies } from 'next/headers';

import { rememberMailLocale } from '@/lib/mail/digest';
import { getSignedInUser } from '@/lib/session';

import { LOCALE_COOKIE, isLocale } from './locale';

/**
 * Remembers the reader's language choice.
 *
 * The cookie holds nothing but one of `locales`: anything else is ignored rather
 * than stored, so the value can never carry more than the switcher offers.
 */
export async function setLocaleAction(locale: string): Promise<void> {
  if (!isLocale(locale)) return;
  const store = await cookies();
  store.set(LOCALE_COOKIE, locale, {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
    httpOnly: true,
  });
  const user = await getSignedInUser();
  if (user) await rememberMailLocale(user.id, locale);
}
