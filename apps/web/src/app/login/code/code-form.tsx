'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/field';

import { signInCodeAction } from '../actions';
import type { CodeFormState } from '../actions';

const initialState: CodeFormState = {};

export function CodeForm({ org, next }: { org?: string; next?: string }) {
  const t = useTranslations('loginCode');
  const tc = useTranslations('common');
  const [state, action, pending] = useActionState(signInCodeAction, initialState);
  return (
    <form action={action} className="grid gap-5">
      {state.error ? <Alert tone="error">{t(`error_${state.error}`)}</Alert> : null}
      {org ? <input type="hidden" name="org" value={org} /> : null}
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <Field label={t('code')} htmlFor="login-code" hint={t('codeHint')}>
        <Input
          id="login-code"
          name="code"
          required
          autoFocus
          maxLength={32}
          autoComplete="one-time-code"
          autoCapitalize="none"
          spellCheck={false}
          className="font-mono"
        />
      </Field>
      <label className="flex items-start gap-2">
        <input type="checkbox" name="trust" className="mt-0.5 size-4" />
        <span>{t('trust')}</span>
      </label>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? tc('loading') : t('submit')}
        </Button>
      </div>
    </form>
  );
}
