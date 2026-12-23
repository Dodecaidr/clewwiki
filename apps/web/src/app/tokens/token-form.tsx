'use client';

import Link from 'next/link';
import { useActionState, useState } from 'react';
import { useTranslations } from 'next-intl';

import { createAgentTokenAction } from './actions';
import type { TokenFormState } from './actions';
import { CopyBlock } from '@/components/copy-block';
import { Alert } from '@/components/ui/card';
import { Button, buttonVariants } from '@/components/ui/button';
import { Field, Input, Label, Select } from '@/components/ui/field';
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
  const [spaceAccess, setSpaceAccess] = useState<'all' | 'selected'>('all');

  return (
    <div className="grid gap-5">
      {state.issuedToken ? (
        <Alert tone="success" className="grid gap-2">
          <p className="font-medium">{t('secretHeading')}</p>
          <CopyBlock code={state.issuedToken} label={state.issuedName} wrap />
          <p className="text-xs text-muted-foreground">{t('secretWarning')}</p>
          <p className="text-xs">
            {t.rich('nextSteps', { code: (chunks) => <code className="font-mono">{chunks}</code> })}
          </p>
          <Link href="/connect" className={buttonVariants({ variant: 'outline', size: 'sm', className: 'justify-self-start max-lg:h-11' })}>
            {t('nextConnect')}
          </Link>
        </Alert>
      ) : null}

      {state.error === 'forbidden' ? <Alert tone="error">{t('notAllowed')}</Alert> : null}
      {state.error === 'expiry' ? (
        <Alert tone="error">{t('expiryHintMember', { days: MAX_MEMBER_TOKEN_DAYS })}</Alert>
      ) : null}
      {state.error === 'createNeedsAll' ? <Alert tone="error">{t('errorCreateNeedsAll')}</Alert> : null}
      {state.error === 'name' ? <Alert tone="error">{t('errorName')}</Alert> : null}
      {state.error === 'scopes' ? <Alert tone="error">{t('errorScopes')}</Alert> : null}
      {state.error === 'spaces' ? <Alert tone="error">{t('errorSpaces')}</Alert> : null}
      {state.error === 'generic' ? <Alert tone="error">{t('errorGeneric')}</Alert> : null}

      <form action={action} className="grid gap-5">
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-medium">{t('scopes')}</legend>
          {choices.map((choice) => (
            <label
              key={choice}
              className="flex min-h-11 items-start gap-3 rounded-(--radius-base) border border-border px-3 py-2.5 text-sm has-checked:border-primary has-checked:bg-secondary"
            >
              <input
                type="radio"
                name="access"
                value={choice}
                checked={access === choice}
                onChange={() => choose(choice)}
                className="mt-0.5 size-4 shrink-0"
              />
              <span className="grid gap-0.5">
                <span className="font-medium">{t(`access_${choice}`)}</span>
                <span className="text-xs text-muted-foreground">{t(`access_${choice}_hint`)}</span>
              </span>
            </label>
          ))}
          {access === 'custom' ? (
            <div className="grid gap-1 pl-3">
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
                    {t(scopeKey(scope))} <code className="font-mono text-xs text-muted-foreground">{scope}</code>
                  </span>
                </label>
              ))}
            </div>
          ) : (
            offered(access).map((scope) => <input key={scope} type="hidden" name="scopes" value={scope} />)
          )}
        </fieldset>

        <Field label={t('name')} htmlFor="name" hint={t('nameHint')}>
          <Input id="name" name="name" required maxLength={100} />
        </Field>

        <Field label={t('expiry')} htmlFor="expiresInDays" hint={isAdmin ? t('expiryHint') : t('expiryHintMember', { days: MAX_MEMBER_TOKEN_DAYS })}>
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


        <fieldset className="grid gap-2">
          <legend className="text-sm font-medium">{t('spaceAccess')}</legend>
          <div className="flex flex-wrap gap-4">
            <div className="flex items-center gap-2">
              <input
                id="space-access-all"
                type="radio"
                name="spaceAccess"
                value="all"
                checked={spaceAccess === 'all'}
                onChange={() => setSpaceAccess('all')}
                className="size-4"
              />
              <Label htmlFor="space-access-all">{t('spaceAccessAll')}</Label>
            </div>
            <div className="flex items-center gap-2">
              <input
                id="space-access-selected"
                type="radio"
                name="spaceAccess"
                value="selected"
                checked={spaceAccess === 'selected'}
                onChange={() => setSpaceAccess('selected')}
                disabled={spaces.length === 0}
                className="size-4"
              />
              <Label htmlFor="space-access-selected">{t('spaceAccessSelected')}</Label>
            </div>
          </div>
          {spaceAccess === 'selected' ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {spaces.map((space) => (
                <div key={space.id} className="flex items-center gap-2">
                  <input
                    id={`space-${space.id}`}
                    type="checkbox"
                    name="spaceIds"
                    value={space.id}
                    className="size-4"
                  />
                  <Label htmlFor={`space-${space.id}`}>
                    {space.name} <span className="font-mono text-xs text-muted-foreground">{space.key}</span>
                  </Label>
                </div>
              ))}
            </div>
          ) : null}
          <p className="text-xs text-muted-foreground">{t('spaceAccessHint')}</p>
        </fieldset>

        <div>
          <Button type="submit" disabled={pending}>
            {pending ? tc('loading') : t('submit')}
          </Button>
        </div>
      </form>
    </div>
  );
}
