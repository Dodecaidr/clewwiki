'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';

import { acceptInvitationAction } from './actions';
import type { JoinFormState } from './actions';
import { Alert } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { fieldErrors } from '@/components/ui/field-errors';

const initialState: JoinFormState = {};

export function JoinForm({
  token,
  email,
  sso,
}: {
  token: string;
  email: string;
  /** The provider's name, where it is the only way to sign in. */
  sso: string | null;
}) {
  const t = useTranslations('join');
  const tc = useTranslations('common');
  const [state, action, pending] = useActionState(acceptInvitationAction, initialState);
  const errors = fieldErrors(state.error, { emailTaken: 'email', password: 'password' }, (code) => t(`error_${code}`));

  return (
    <form action={action} className="grid gap-5">
      {errors.form ? <Alert tone="error">{errors.form}</Alert> : null}
      <input type="hidden" name="token" value={token} />

      <Field label={t('email')} htmlFor="join-email" error={errors.at('email')} hint={t('emailHint')}>
        <Input id="join-email" type="email" value={email} readOnly autoComplete="username" />
      </Field>
      <Field label={t('name')} htmlFor="join-name" hint={t('nameHint')}>
        <Input id="join-name" name="name" required maxLength={100} autoComplete="name" />
      </Field>
      {sso === null ? (
        <Field label={t('password')} htmlFor="join-password" error={errors.at('password')} hint={t('passwordHint')}>
          <Input
            id="join-password"
            name="password"
            type="password"
            required
            minLength={12}
            maxLength={256}
            autoComplete="new-password"
          />
        </Field>
      ) : (
        <p className="text-muted-foreground">{t('noPassword', { name: sso })}</p>
      )}
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? tc('loading') : t('submit')}
        </Button>
      </div>
    </form>
  );
}
