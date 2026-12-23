import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { Card, CardBody, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { loginHref } from '@/lib/login-href';
import { MAX_CUSTOM_ROLES, listCustomRoles } from '@/lib/members/custom-roles';
import type { CustomRoleListing } from '@/lib/members/custom-roles';
import { getSessionContext } from '@/lib/session';

import { CreateRoleForm, DeleteRoleForm, EditRoleForm } from './role-forms';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('members');
  return { title: t('rolesTitle') };
}

export default async function RolesPage() {
  const session = await getSessionContext();
  if (!session) redirect(await loginHref());
  if (session.role !== 'admin') redirect('/settings/members');

  const t = await getTranslations('members');
  const roles = await listCustomRoles(session.workspace.id);
  /** What sets the role apart from the one it is based on, in words. */
  const differences = (role: CustomRoleListing): string =>
    [
      role.base === 'viewer' && role.canComment ? t('roleDiffComment') : null,
      role.base === 'editor' && !role.canDelete ? t('roleDiffNoDelete') : null,
      role.canCreateSpaces ? t('roleDiffCreate') : null,
      role.canConnectAgents ? t('roleDiffAgents') : null,
    ]
      .filter((part) => part !== null)
      .join(', ') || t('roleDiffNone');

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <Link href="/settings/members" className="text-sm text-muted-foreground underline-offset-2 hover:underline">
          ← {t('title')}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{t('rolesTitle')}</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">{t('rolesIntro')}</p>
      </div>

      {roles.length > 0 ? (
        <ul className="grid gap-3">
          {roles.map((role) => (
            <li key={role.id} className="rounded-(--radius-base) border border-border">
              <details>
                <summary className="grid cursor-pointer gap-1 px-4 py-3">
                  <span className="flex flex-wrap items-baseline gap-x-3">
                    <span className="font-medium [overflow-wrap:anywhere]">{role.name}</span>
                    <span className="text-xs text-muted-foreground">{t('roleMembers', { count: role.members })}</span>
                    <span aria-hidden className="ml-auto text-xs text-muted-foreground">▾</span>
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {t(`role_${role.base}`)}: {differences(role)}
                  </span>
                </summary>
                <div className="grid gap-5 border-t border-border px-4 py-4">
                  <EditRoleForm role={role} />
                  <DeleteRoleForm
                    role={role}
                    others={roles.filter((other) => other.id !== role.id).map(({ id, name }) => ({ id, name }))}
                  />
                </div>
              </details>
            </li>
          ))}
        </ul>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t('roleNew')}</CardTitle>
          <CardDescription>{t('roleNewIntro', { limit: MAX_CUSTOM_ROLES })}</CardDescription>
        </CardHeader>
        <CardBody>
          {roles.length >= MAX_CUSTOM_ROLES ? <p className="text-sm">{t('error_roleLimit')}</p> : <CreateRoleForm />}
        </CardBody>
      </Card>
    </div>
  );
}
