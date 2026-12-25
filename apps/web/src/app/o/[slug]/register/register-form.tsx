'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';

import { requestAccessAction } from './actions';
import type { RegisterFormState } from './actions';
import { Alert } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { fieldErrors } from '@/components/ui/field-errors';

const initialState: RegisterFormState = {};

/** The full form for a stranger; only the message for a signed-in account. */
export function RegisterForm({ org, signedIn }: { org: string; signedIn: boolean }) {
  const t = useTranslations('register');
  const tc = useTranslations('common');
  const [state, action, pending] = useActionState(requestAccessAction, initialState);
  const errors = fieldErrors(state.error, { name: 'name', email: 'email', emailTaken: 'email', password: 'password' }, (code) => t(`error_${code}`));

  return (
    <form action={action} className="grid gap-5">
      {errors.form ? <Alert tone="error">{errors.form}</Alert> : null}
      <input type="hidden" name="org" value={org} />
      {signedIn ? null : (
        <>
          <Field label={t('name')} htmlFor="reg-name" error={errors.at('name')}>
            <Input id="reg-name" name="name" required maxLength={100} autoComplete="name" />
          </Field>
          <Field label={t('email')} htmlFor="reg-email" error={errors.at('email')}>
            <Input id="reg-email" name="email" type="email" required maxLength={254} autoComplete="username" />
          </Field>
          <Field label={t('password')} htmlFor="reg-password" error={errors.at('password')} hint={t('passwordHint')}>
            <Input
              id="reg-password"
              name="password"
              type="password"
              required
              minLength={12}
              maxLength={256}
              autoComplete="new-password"
            />
          </Field>
        </>
      )}
      <Field label={t('message')} htmlFor="reg-message" hint={t('messageHint')}>
        <textarea
          id="reg-message"
          name="message"
          maxLength={1000}
          rows={3}
          className="field w-full px-3 py-2.5 text-base"
        />
      </Field>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? tc('loading') : t('submit')}
        </Button>
      </div>
    </form>
  );
}
