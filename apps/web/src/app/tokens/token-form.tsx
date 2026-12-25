'use client';

import Link from 'next/link';
import { useActionState, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';

import { createAgentTokenAction } from './actions';
import type { TokenFormState } from './actions';
import { CopyBlock } from '@/components/copy-block';
import { Alert } from '@/components/ui/card';
import { Button, buttonVariants } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';
import { MAX_MEMBER_TOKEN_DAYS, SCOPE_PRESETS, scopeKey } from '@/lib/scopes';
import type { AgentScope, ScopePreset } from '@/lib/scopes';

const initialState: TokenFormState = {};

const EXPIRY_CHOICES = [7, 30, 90, 365] as const;

export interface TokenFormSpace {
  id: string;
  key: string;
  name: string;
}

export function TokenForm({
  spaces,
  scopes,
  isAdmin,
  preset,
}: {
  spaces: TokenFormSpace[];
  /** What this person can hand on; the rest is not offered. */
  scopes: AgentScope[];
  isAdmin: boolean;
  /** The set to start from; whoever fills the form in still decides. */
  preset: ScopePreset;
}) {
  const t = useTranslations('tokens');
  const tc = useTranslations('common');
  const [state, action, pending] = useActionState(createAgentTokenAction, initialState);
  // Never more than this person can hand on.
  const offered = (name: ScopePreset): AgentScope[] => SCOPE_PRESETS[name].filter((scope) => scopes.includes(scope));
  const mayWrite = scopes.includes('pages:write');
  const choices = (['read', 'write', 'custom'] as const).filter((choice) => choice !== 'write' || mayWrite);
  const [access, setAccess] = useState<ScopePreset | 'custom'>(preset === 'write' && mayWrite ? 'write' : 'read');
  const [picked, setPicked] = useState<AgentScope[]>([]);
  const choose = (next: ScopePreset | 'custom') => {
    // Picking one by one starts from what was chosen a moment ago.
    if (next === 'custom' && access !== 'custom') setPicked(offered(access));
    setAccess(next);
  };
  // Shown once, and above a long form: whoever pressed the button is taken to it.
  const issued = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.issuedToken) issued.current?.focus();
  }, [state.issuedToken]);
  const [spaceAccess, setSpaceAccess] = useState<'all' | 'selected'>('all');

  return (
    <div className="grid gap-5">
      {state.issuedToken ? (
        <div ref={issued} tabIndex={-1} className="scroll-mt-24">
        <Alert tone="success" className="grid gap-2">
          <p className="font-medium">{t('secretHeading')}</p>
          <CopyBlock code={state.issuedToken} label={state.issuedName} wrap />
          <p className="text-sm text-muted-foreground">{t('secretWarning')}</p>
          <p className="text-sm">
            {t.rich('nextSteps', { code: (chunks) => <code className="font-mono">{chunks}</code> })}
          </p>
          <Link href="/connect" className={buttonVariants({ variant: 'outline', size: 'sm', className: 'justify-self-start' })}>
            {t('nextConnect')}
          </Link>
        </Alert>
        </div>
      ) : null}

      {state.error === 'forbidden' ? <Alert tone="error">{t('notAllowed')}</Alert> : null}
      {state.error === 'createNeedsAll' ? <Alert tone="error">{t('errorCreateNeedsAll')}</Alert> : null}
      {state.error === 'scopes' ? <Alert tone="error">{t('errorScopes')}</Alert> : null}
      {state.error === 'spaces' ? <Alert tone="error">{t('errorSpaces')}</Alert> : null}
      {state.error === 'generic' ? <Alert tone="error">{t('errorGeneric')}</Alert> : null}

      <form action={action} className="grid gap-5">
        <fieldset>
          <legend className="mb-2 text-sm font-semibold">{t('scopes')}</legend>
          <div className="options">
          {choices.map((choice) => (
            <label
              key={choice}
              className="option"
            >
              <input
                type="radio"
                name="access"
                value={choice}
                checked={access === choice}
                onChange={() => choose(choice)}
                className="mt-1 size-4 shrink-0"
              />
              <span className="grid gap-0.5">
                <span className="option-name">{t(`access_${choice}`)}</span>
                <span className="text-sm text-muted-foreground">{t(`access_${choice}_hint`)}</span>
              </span>
            </label>
          ))}
          {access === 'custom' ? (
            <div className="grid gap-1 bg-muted py-2 pl-11 pr-4">
              {scopes.map((scope) => (
                <label key={scope} className="flex min-h-9 items-start gap-3 py-1.5 text-sm max-lg:min-h-11">
                  <input
                    type="checkbox"
                    name="scopes"
                    value={scope}
                    checked={picked.includes(scope)}
                    onChange={(event) =>
                      setPicked((held) => (event.target.checked ? [...held, scope] : held.filter((one) => one !== scope)))
                    }
                    className="mt-0.5 size-4 shrink-0"
                  />
                  <span>
                    {t(scopeKey(scope))} <code className="font-mono text-sm text-muted-foreground">{scope}</code>
                  </span>
                </label>
              ))}
            </div>
          ) : (
            offered(access).map((scope) => <input key={scope} type="hidden" name="scopes" value={scope} />)
          )}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-2 text-sm font-semibold">{t('spaceAccess')}</legend>
          <div className="options">
            {(['all', 'selected'] as const).map((choice) => (
              <label key={choice} className="option">
                <input
                  type="radio"
                  name="spaceAccess"
                  value={choice}
                  checked={spaceAccess === choice}
                  onChange={() => setSpaceAccess(choice)}
                  disabled={choice === 'selected' && spaces.length === 0}
                  className="mt-1 size-4 shrink-0"
                />
                <span className="option-name">{t(choice === 'all' ? 'spaceAccessAll' : 'spaceAccessSelected')}</span>
              </label>
            ))}
            {spaceAccess === 'selected' ? (
              <div className="flex max-h-72 flex-wrap gap-x-5 gap-y-1 overflow-y-auto bg-muted py-2 pl-11 pr-4">
                {spaces.map((space) => (
                  <label key={space.id} className="flex min-h-9 items-center gap-2 max-lg:min-h-11">
                    <input type="checkbox" name="spaceIds" value={space.id} className="size-4 shrink-0" />
                    <span>{space.name}</span>
                  </label>
                ))}
              </div>
            ) : null}
          </div>
          <p className="mt-2 max-w-[35rem] text-sm text-muted-foreground">{t('spaceAccessHint')}</p>
        </fieldset>

        <Field label={t('name')} htmlFor="name" error={state.error === 'name' ? t('errorName') : undefined} hint={t('nameHint')}>
          <Input id="name" name="name" required maxLength={100} />
        </Field>

        <Field
          label={t('expiry')}
          htmlFor="expiresInDays"
          // The hint already says what is allowed: refused, it is the error.
          error={state.error === 'expiry' ? t('expiryHintMember', { days: MAX_MEMBER_TOKEN_DAYS }) : undefined}
          hint={isAdmin ? t('expiryHint') : state.error === 'expiry' ? undefined : t('expiryHintMember', { days: MAX_MEMBER_TOKEN_DAYS })}
        >
          {/* A fixed lifetime is preselected; "no expiry" stays available as a
              deliberate choice at the end of the list, never the default. */}
          <Select id="expiresInDays" name="expiresInDays" defaultValue="30">
            {EXPIRY_CHOICES.filter((days) => isAdmin || days <= MAX_MEMBER_TOKEN_DAYS).map((days) => (
              <option key={days} value={days}>
                {t('expiryDays', { days })}
              </option>
            ))}
            {isAdmin ? <option value="0">{t('expiryNever')}</option> : null}
          </Select>
        </Field>

        <div>
          <Button type="submit" disabled={pending}>
            {pending ? tc('loading') : t('submit')}
          </Button>
        </div>
      </form>
    </div>
  );
}
