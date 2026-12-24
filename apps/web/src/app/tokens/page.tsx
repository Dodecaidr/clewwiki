import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { RevokeButton, TakeOverButton } from './revoke-button';
import { TokenForm } from './token-form';
import { PageHead } from '@/components/page-head';
import { Alert } from '@/components/ui/card';
import { Section } from '@/components/ui/section';
import { loginHref } from '@/lib/login-href';
import { listAgentTokens } from '@/lib/agent-tokens';
import { classifyTokenLifecycle } from '@/lib/agent-token-crypto';
import { grantableScopes, mayConnectAgents } from '@/lib/roles';
import { isAgentScope, presetOf, scopeKey } from '@/lib/scopes';
import { getSessionContext } from '@/lib/session';
import { getWhen } from '@/lib/when';
import { assertSameWorkspace } from '@/lib/workspace';
import { findSpaces } from '@/lib/spaces/visibility';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('tokens');
  return { title: t('title') };
}

export default async function TokensPage({ searchParams }: { searchParams: Promise<{ preset?: string }> }) {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }

  const t = await getTranslations('tokens');
  const when = await getWhen();
  const isAdmin = session.role === 'admin';
  const mayConnect = mayConnectAgents(session);
  const [tokens, spaces] = await Promise.all([
    // An administrator answers for all of them; everybody else sees their own.
    listAgentTokens(session.workspace.id, isAdmin ? {} : { ownerId: session.userId }),
    findSpaces(session, { includeArchived: true }),
  ]);
  const spaceKeyById = new Map(spaces.map((space) => [space.id, space.key]));

  // The query already filters by workspace; this re-asserts it on the rows we
  // are about to render, so a future change to the query cannot quietly widen
  // what this page shows.
  for (const token of tokens) {
    assertSameWorkspace(session.workspace.id, token.workspaceId);
  }

  const rows = tokens.map((token) => {
    const state = classifyTokenLifecycle(token);
    const preset = presetOf(token.scopes);
    return {
      token,
      state,
      owner:
        token.binding === 'standalone'
          ? t('ownerNone')
          : token.ownerId === session.userId
            ? t('ownerYou')
            : token.ownerName
              ? t('ownerIs', { name: token.ownerName })
              : t('ownerGone'),
      access: preset
        ? t(`access_${preset}`)
        : token.scopes.map((scope) => (isAgentScope(scope) ? t(scopeKey(scope)) : scope)).join('; ') || '—',
      spaces:
        token.spaceIds === null
          ? t('allSpaces')
          : t('onlySpaces', { spaces: token.spaceIds.map((id) => spaceKeyById.get(id) ?? '?').join(', ') || '—' }),
      stopped: state === 'active' && token.stoppedBy !== null ? t(`stopped_${token.stoppedBy}`) : null,
    };
  });
  const live = rows.filter((row) => row.state === 'active');
  const past = rows.filter((row) => row.state !== 'active');

  const list = (items: typeof rows) => (
    <ul className="rows">
      {items.map(({ token, state, owner, access, spaces: reach, stopped }) => (
        <li key={token.id} className="row">
          <div className="grid min-w-0 gap-1">
            <span className="row-title">{token.name}</span>
            <span className="text-sm text-muted-foreground" title={token.scopes.join(', ')}>
              {access}, {reach}, {owner}
            </span>
            {stopped ? <span className="text-sm font-semibold text-destructive">{stopped}</span> : null}
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 sm:w-64 sm:shrink-0 lg:w-auto">
            <span className="text-sm text-muted-foreground">
              {token.lastUsedAt ? t('usedWhen', { when: when(token.lastUsedAt, { dayOnly: true }) }) : t('usedNever')}
              {', '}
              {state === 'revoked'
                ? t('statusRevoked').toLowerCase()
                : token.expiresAt
                  ? t(state === 'expired' ? 'expiredWhen' : 'expiresWhen', { when: when(token.expiresAt, { dayOnly: true }) })
                  : t('expiresNever')}
            </span>
            {state === 'active' ? (
              <>
                {isAdmin && token.ownerId !== session.userId ? <TakeOverButton tokenId={token.id} tokenName={token.name} /> : null}
                <RevokeButton tokenId={token.id} tokenName={token.name} />
              </>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );

  return (
    <div>
      <PageHead title={t('title')} />

      {mayConnect ? (
        <Section title={t('createHeading')} note={<p>{t('intro')}</p>}>
          <TokenForm
            spaces={spaces.map((space) => ({ id: space.id, key: space.key, name: space.name }))}
            scopes={grantableScopes(session)}
            isAdmin={isAdmin}
            preset={(await searchParams).preset === 'write' ? 'write' : 'read'}
          />
        </Section>
      ) : (
        <Alert className="mb-8">{t('notAllowed')}</Alert>
      )}

      <Section title={t('listHeading')} note={live.length > 0 ? <p>{t('liveCount', { count: live.length })}</p> : null}>
        {live.length === 0 ? <p className="text-muted-foreground">{isAdmin ? t('listEmpty') : t('listEmptyOwn')}</p> : list(live)}
        {past.length > 0 ? (
          <details className="mt-4">
            <summary className="tlink cursor-pointer text-sm">{t('pastTokens', { count: past.length })}</summary>
            <div className="mt-2">{list(past)}</div>
          </details>
        ) : null}
      </Section>
    </div>
  );
}
