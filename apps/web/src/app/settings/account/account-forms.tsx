'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';

import { changeNameAction, changePasswordAction, sendConfirmationAction, setMailAction } from './actions';
import type { AccountFormState, ConfirmAddressState } from './actions';
import { Alert } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { fieldErrors } from '@/components/ui/field-errors';
import { Outcome as Focused } from '@/components/ui/outcome';

const initialState: AccountFormState = {};

function useErrors(state: AccountFormState) {
  const t = useTranslations('members');
  return fieldErrors(state.error, { name: 'name', currentPassword: 'current', password: 'new' }, (code) => t(`error_${code}`));
}

function Outcome({ state, saved }: { state: AccountFormState; saved: string }) {
  const { form } = useErrors(state);
  if (form) return <Alert tone="error">{form}</Alert>;
  return state.saved ? <Alert tone="info">{saved}</Alert> : null;
}

export function NameForm({ name }: { name: string }) {
  const t = useTranslations('account');
  const tc = useTranslations('common');
  const [state, action, pending] = useActionState(changeNameAction, initialState);
  const errors = useErrors(state);
  return (
    <form action={action} className="grid gap-5">
      <Outcome state={state} saved={t('nameSaved')} />
      <Field label={t('name')} htmlFor="account-name" error={errors.at('name')} hint={t('nameHint')}>
        <Input id="account-name" name="name" required maxLength={100} defaultValue={name} autoComplete="name" />
      </Field>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? tc('loading') : t('saveName')}
        </Button>
      </div>
    </form>
  );
}

export function PasswordForm({ email }: { email: string }) {
  const t = useTranslations('account');
  const tc = useTranslations('common');
  const [state, action, pending] = useActionState(changePasswordAction, initialState);
  const errors = useErrors(state);
  return (
    <form action={action} className="grid gap-5">
      <Outcome state={state} saved={t('passwordSaved')} />
      {/* Present for password managers, which file the new password under it. */}
      <input type="text" name="username" value={email} readOnly hidden autoComplete="username" />
      <Field label={t('currentPassword')} htmlFor="account-current" error={errors.at('current')}>
        <Input id="account-current" name="currentPassword" type="password" required autoComplete="current-password" />
      </Field>
      <Field label={t('newPassword')} htmlFor="account-new" error={errors.at('new')} hint={t('newPasswordHint')}>
        <Input
          id="account-new"
          name="newPassword"
          type="password"
          required
          minLength={12}
          maxLength={256}
          autoComplete="new-password"
        />
      </Field>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? tc('loading') : t('savePassword')}
        </Button>
      </div>
    </form>
  );
}

/** Whether the daily message comes. */
export function ConfirmAddressForm({ email }: { email: string }) {
  const t = useTranslations('confirmAddress');
  const [state, action, pending] = useActionState(sendConfirmationAction, {} as ConfirmAddressState);
  const sent = state.status === 'sent';
  return (
    <form action={action} className="grid justify-items-start gap-3">
      <Focused at={state.status ? state : null}>
        {state.status && state.status !== 'confirmed' ? (
          <Alert tone={sent ? 'success' : 'error'}>{t(`send_${state.status}`, { email })}</Alert>
        ) : null}
      </Focused>
      <p className="[overflow-wrap:anywhere]">{t('needed', { email })}</p>
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {t('send')}
      </Button>
    </form>
  );
}

export function MailForm({ enabled, email }: { enabled: boolean; email: string }) {
  const t = useTranslations('account');
  const [state, action, pending] = useActionState(setMailAction, initialState);
  return (
    <form action={action} className="grid justify-items-start gap-3">
      <Outcome state={state} saved={t('mailSaved')} />
      <input type="hidden" name="enabled" value={enabled ? 'off' : 'on'} />
      <p className="[overflow-wrap:anywhere]">{enabled ? t('mailOn', { email }) : t('mailOff')}</p>
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {enabled ? t('mailStop') : t('mailStart')}
      </Button>
    </form>
  );
}
