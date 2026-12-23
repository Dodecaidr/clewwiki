'use server';

import { headers } from 'next/headers';
import { after } from 'next/server';
import { getTranslations } from 'next-intl/server';
import { z } from 'zod';

import { clientKey } from '@/lib/client-address';
import { getAppBaseUrl } from '@/lib/env';
import { readMailSettings } from '@/lib/mail/settings';
import { sendMail } from '@/lib/mail/smtp';
import { consumeResetRequest, createMailedReset } from '@/lib/members/account';

export interface ForgotFormState {
  status?: 'sent' | 'invalid' | 'off';
}

/**
 * Asks for a reset link by mail. The answer is the same whether or not there is
 * such an account, and is given before anything is looked up, so neither its
 * words nor its timing say who has one.
 */
export async function requestResetAction(_previous: ForgotFormState, formData: FormData): Promise<ForgotFormState> {
  const settings = readMailSettings();
  if (settings === null) return { status: 'off' };
  const parsed = z.email().max(320).safeParse(formData.get('email'));
  if (!parsed.success) return { status: 'invalid' };

  const email = parsed.data;
  const client = clientKey(new Headers(await headers()));
  const t = await getTranslations('forgot');
  after(async () => {
    try {
      if (!consumeResetRequest(email.trim().toLowerCase(), client)) return;
      const reset = await createMailedReset(email);
      if (!reset) return;
      // The configured address, never the one the request came in on.
      const url = `${getAppBaseUrl().replace(/\/+$/, '')}/reset/${reset.token}`;
      await sendMail(settings, {
        to: reset.email,
        subject: t('mailSubject'),
        text: t('mailBody', { name: reset.name, url }),
      });
    } catch (error) {
      console.error('[mail] a password reset message could not be sent', error);
    }
  });
  return { status: 'sent' };
}
