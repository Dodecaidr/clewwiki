'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';

import { Alert } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';

import { requestResetAction } from './actions';
import type { ForgotFormState } from './actions';

const initialState: ForgotFormState = {};

export function ForgotForm() {
  const t = useTranslations('forgot');
  const tc = useTranslations('common');
  const [state, action, pending] = useActionState(requestResetAction, initialState);
  if (state.status === 'sent') return <Alert tone="success">{t('sent')}</Alert>;

  return (
    <form action={action} className="grid gap-5">
      {state.status === 'off' ? <Alert tone="error">{t('off')}</Alert> : null}
      <Field label={t('email')} htmlFor="forgot-email" error={state.status === 'invalid' ? t('invalid') : undefined}>
        <Input id="forgot-email" name="email" type="email" required autoComplete="username" />
      </Field>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? tc('loading') : t('submit')}
        </Button>
      </div>
    </form>
  );
}
