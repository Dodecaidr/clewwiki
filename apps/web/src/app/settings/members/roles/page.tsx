import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { Icon } from '@/components/icons';
import { PageHead } from '@/components/page-head';
import { Section } from '@/components/ui/section';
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
    <div>
      <PageHead title={t('rolesTitle')} crumbsLabel={t('title')} crumbs={[{ label: t('title'), href: "/settings/members" }, { label: t('rolesTitle') }]} lead={t('rolesIntro')} />

      {roles.length > 0 ? (
        <ul className="border-t-2 border-foreground">
          {roles.map((role) => (
            <li key={role.id} className="border-b border-border">
              <details>
                <summary className="grid cursor-pointer list-none gap-1 py-3.5 hover:bg-secondary [&::-webkit-details-marker]:hidden">
                  <span className="flex flex-wrap items-baseline gap-x-3">
                    <span className="row-title">{role.name}</span>
                    <span className="text-sm text-muted-foreground">{t('roleMembers', { count: role.members })}</span>
                    <Icon name="down" className="ml-auto self-center" />
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {t(`role_${role.base}`)}: {differences(role)}
                  </span>
                </summary>
                <div className="grid gap-6 pb-6 pt-2">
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

      <Section className="mt-10" title={t('roleNew')} note={<p>{t('roleNewIntro', { limit: MAX_CUSTOM_ROLES })}</p>}>
        {roles.length >= MAX_CUSTOM_ROLES ? <p className="text-sm">{t('error_roleLimit')}</p> : <CreateRoleForm />}
      </Section>
    </div>
  );
}
