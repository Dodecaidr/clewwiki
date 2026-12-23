'use client';

import { useTranslations } from 'next-intl';

import { ConfirmAction } from '@/components/confirm-action';

import { revokeAgentTokenAction, takeOverAgentTokenAction } from './actions';

export function RevokeButton({ tokenId, tokenName }: { tokenId: string; tokenName: string }) {
  const t = useTranslations('tokens');
  return (
    <ConfirmAction
      action={revokeAgentTokenAction}
      fields={{ tokenId }}
      label={t('revoke')}
      accessibleLabel={`${t('revoke')}: ${tokenName}`}
      title={t('revokeAsk', { name: tokenName })}
      description={t('revokeWhat')}
      confirm={t('revokeConfirm')}
      destructive
      problem={(state) => (state.error ? t('revokeError') : null)}
    />
  );
}

/** For an administrator: the agent answers to them from now on, and keeps its secret. */
export function TakeOverButton({ tokenId, tokenName }: { tokenId: string; tokenName: string }) {
  const t = useTranslations('tokens');
  return (
    <ConfirmAction
      action={takeOverAgentTokenAction}
      fields={{ tokenId }}
      label={t('takeOver')}
      accessibleLabel={`${t('takeOver')}: ${tokenName}`}
      title={t('takeOverAsk', { name: tokenName })}
      description={t('takeOverHint')}
      problem={(state) => (state.error ? t('takeOverError') : null)}
    />
  );
}
