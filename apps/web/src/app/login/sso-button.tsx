'use client';

import { useTranslations } from 'next-intl';

import { signInWithSsoAction } from './actions';
import { Button } from '@/components/ui/button';

/**
 * The provider's button, under the password form and separated from it; the
 * main one where passwords are switched off.
 *
 * A form rather than a link, so that leaving for the provider is a POST from
 * this origin — a link would let another site start the round trip on a
 * visitor's behalf.
 */
export function SsoButton({ name, alone = false }: { name: string; alone?: boolean }) {
  const t = useTranslations('login');

  return (
    <form action={signInWithSsoAction}>
      <Button type="submit" variant={alone ? 'primary' : 'outline'}>
        {t('ssoSubmit', { name })}
      </Button>
    </form>
  );
}
