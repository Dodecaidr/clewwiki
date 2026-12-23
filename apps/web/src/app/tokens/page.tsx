import { Fragment } from 'react';
import { redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { RevokeButton, TakeOverButton } from './revoke-button';
import { TokenForm } from './token-form';
import { Alert, Card, CardBody, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { loginHref } from '@/lib/login-href';
import { listAgentTokens } from '@/lib/agent-tokens';
import { classifyTokenLifecycle } from '@/lib/agent-token-crypto';
import { grantableScopes, mayConnectAgents } from '@/lib/roles';
import { isAgentScope, presetOf, scopeKey } from '@/lib/scopes';
import { getSessionContext } from '@/lib/session';
import { assertSameWorkspace } from '@/lib/workspace';
import { formatDateTime } from '@/lib/utils';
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
  const format = await getFormatter();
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

  const statusLabel = {
    active: t('statusActive'),
    revoked: t('statusRevoked'),
    expired: t('statusExpired'),
  } as const;

  const rows = tokens.map((token) => {
    const state = classifyTokenLifecycle(token);
    const preset = presetOf(token.scopes);
    return {
      token,
      owner: token.binding === 'standalone' ? t('ownerNone') : (token.ownerName ?? t('ownerGone')),
      access: preset
        ? t(`access_${preset}`)
        : token.scopes.map((scope) => (isAgentScope(scope) ? t(scopeKey(scope)) : scope)).join('; ') || '—',
      spaces:
        token.spaceIds === null
          ? t('allSpaces')
          : token.spaceIds.map((id) => spaceKeyById.get(id) ?? '?').join(', ') || '—',
      status:
        state === 'active' && token.stoppedBy !== null ? (
          <span className="text-destructive">{t(`stopped_${token.stoppedBy}`)}</span>
        ) : (
          statusLabel[state]
        ),
      actions:
        state === 'active' ? (
          <div className="flex flex-wrap gap-2">
            {isAdmin && token.ownerId !== session.userId ? <TakeOverButton tokenId={token.id} tokenName={token.name} /> : null}
            <RevokeButton tokenId={token.id} tokenName={token.name} />
          </div>
        ) : null,
    };
  });

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
      <div className="grid gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{t('title')}</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">{t('intro')}</p>
      </div>

      {mayConnect ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('createHeading')}</CardTitle>
          </CardHeader>
          <CardBody>
            <TokenForm
              spaces={spaces.map((space) => ({ id: space.id, key: space.key, name: space.name }))}
              scopes={grantableScopes(session)}
              isAdmin={isAdmin}
              preset={(await searchParams).preset === 'write' ? 'write' : 'read'}
            />
          </CardBody>
        </Card>
      ) : (
        <Alert>{t('notAllowed')}</Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t('listHeading')}</CardTitle>
          <CardDescription>{session.workspace.name}</CardDescription>
        </CardHeader>
        <CardBody>
          {tokens.length === 0 ? (
            <p className="text-sm text-muted-foreground">{isAdmin ? t('listEmpty') : t('listEmptyOwn')}</p>
          ) : (
            <>
            <ul className="grid gap-3 lg:hidden">
              {rows.map(({ token, owner, access, spaces: reach, status, actions }) => (
                <li key={token.id} className="grid gap-2 rounded-(--radius-base) border border-border p-4 text-sm">
                  <div className="grid gap-0.5">
                    <span className="font-medium [overflow-wrap:anywhere]">{token.name}</span>
                    <span className="text-xs">{status}</span>
                  </div>
                  <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
                    {(
                      [
                        ['columnScopes', access],
                        ['columnSpaces', reach],
                        ['columnOwner', owner],
                        ['columnExpires', formatDateTime(format, token.expiresAt) ?? t('never')],
                        ['columnLastUsed', formatDateTime(format, token.lastUsedAt) ?? t('never')],
                      ] as const
                    ).map(([label, value]) => (
                      <Fragment key={label}>
                        <dt className="text-muted-foreground">{t(label)}</dt>
                        <dd className="[overflow-wrap:anywhere]">{value}</dd>
                      </Fragment>
                    ))}
                  </dl>
                  {actions}
                </li>
              ))}
            </ul>
            <div className="overflow-x-auto max-lg:hidden">
              <table className="w-full min-w-[56rem] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="py-2 pr-4 font-medium">{t('columnName')}</th>
                    <th className="py-2 pr-4 font-medium">{t('columnOwner')}</th>
                    <th className="py-2 pr-4 font-medium">{t('columnScopes')}</th>
                    <th className="py-2 pr-4 font-medium">{t('columnSpaces')}</th>
                    <th className="py-2 pr-4 font-medium">{t('columnCreated')}</th>
                    <th className="py-2 pr-4 font-medium">{t('columnExpires')}</th>
                    <th className="py-2 pr-4 font-medium">{t('columnLastUsed')}</th>
                    <th className="py-2 pr-4 font-medium">{t('columnStatus')}</th>
                    <th className="py-2 font-medium" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ token, owner, access, spaces: reach, status, actions }) => (
                    <tr key={token.id} className="border-b border-border/60 align-top last:border-0">
                      <td className="py-3 pr-4 font-medium [overflow-wrap:anywhere]">{token.name}</td>
                      <td className="py-3 pr-4 text-muted-foreground">{owner}</td>
                      <td className="py-3 pr-4 text-muted-foreground" title={token.scopes.join(', ')}>
                        {access}
                      </td>
                      <td className="py-3 pr-4 text-muted-foreground">{reach}</td>
                      <td className="py-3 pr-4 text-muted-foreground">{formatDateTime(format, token.createdAt)}</td>
                      <td className="py-3 pr-4 text-muted-foreground">
                        {formatDateTime(format, token.expiresAt) ?? t('never')}
                      </td>
                      <td className="py-3 pr-4 text-muted-foreground">
                        {formatDateTime(format, token.lastUsedAt) ?? t('never')}
                      </td>
                      <td className="py-3 pr-4">{status}</td>
                      <td className="py-3">{actions}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
