'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';

import { revokeAgentTokenAction, takeOverAgentTokenAction } from './actions';
import type { TokenFormState } from './actions';
import { Button } from '@/components/ui/button';

const initialState: TokenFormState = {};

export function RevokeButton({ tokenId, tokenName }: { tokenId: string; tokenName: string }) {
  const t = useTranslations('tokens');
  const [, action, pending] = useActionState(revokeAgentTokenAction, initialState);

  return (
    <form action={action}>
      <input type="hidden" name="tokenId" value={tokenId} />
      <Button
        type="submit"
        variant="outline"
        size="sm"
        disabled={pending}
        aria-label={`${t('revoke')} — ${tokenName}`}
      >
        {t('revoke')}
      </Button>
    </form>
  );
}

/** For an administrator: the agent answers to them from now on, and keeps its secret. */
export function TakeOverButton({ tokenId, tokenName }: { tokenId: string; tokenName: string }) {
  const t = useTranslations('tokens');
  const [state, action, pending] = useActionState(takeOverAgentTokenAction, initialState);

  return (
    <form action={action}>
      <input type="hidden" name="tokenId" value={tokenId} />
      <Button
        type="submit"
        variant="outline"
        size="sm"
        disabled={pending}
        title={t('takeOverHint')}
        aria-label={`${t('takeOver')} — ${tokenName}`}
      >
        {t('takeOver')}
      </Button>
      {state.error ? <p className="mt-1 text-xs text-destructive">{t('takeOverError')}</p> : null}
    </form>
  );
}
