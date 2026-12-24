import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { Button } from '@/components/ui/button';
import { PageHead } from '@/components/page-head';
import { Section } from '@/components/ui/section';
import { loginHref } from '@/lib/login-href';
import { getAuthBaseUrl } from '@/lib/env';
import { listAllOrganizations } from '@/lib/orgs/service';
import { awaitsTwoStep, getSessionContext, getSignedInUser } from '@/lib/session';
import { isInstanceAdmin, listMembershipsForUser } from '@/lib/workspace';

import { switchOrganizationAction } from './actions';
import { CreateOrgForm } from './create-org-form';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('orgs');
  return { title: t('title') };
}

/**
 * The organizations of the signed-in account, a switch between them, and —
 * for an instance administrator — every organization on the instance and the
 * form that creates one.
 */
export default async function OrganizationsPage() {
  const user = await getSignedInUser();
  if (!user) redirect(await loginHref());

  const t = await getTranslations('orgs');
  const [mine, admin, session] = await Promise.all([
    listMembershipsForUser(user.id),
    isInstanceAdmin(user.id).then(async (yes) => yes && !(await awaitsTwoStep())),
    getSessionContext(),
  ]);
  const all = admin ? await listAllOrganizations(user.id) : [];
  const base = getAuthBaseUrl().replace(/\/+$/, '');
  const mineIds = new Set(mine.map((org) => org.workspaceId));

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHead title={t('title')} lead={t('intro')} />

      <Section title={t('mineHeading')}>
        {mine.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('mineNone')}</p>
        ) : (
          <ul className="rows">
            {mine.map((org) => {
              const current = session?.workspaceId === org.workspaceId;
              return (
                <li
                  key={org.workspaceId}
                  className="row !flex-row flex-wrap items-center"
                >
                  <span className="grid min-w-0 gap-0.5">
                    <span className="row-title">{org.name}</span>
                    <span className="text-sm text-muted-foreground">
                      <span className="font-mono">/o/{org.slug}</span>, {t(`role_${org.role}`)}
                    </span>
                  </span>
                  <span className="ml-auto">
                    {current ? (
                      <span className="text-sm text-muted-foreground">{t('current')}</span>
                    ) : (
                      <form action={switchOrganizationAction}>
                        <input type="hidden" name="workspaceId" value={org.workspaceId} />
                        <Button type="submit" variant="outline" size="sm">
                          {t('switch')}
                        </Button>
                      </form>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      {admin ? (
        <>
          <Section title={t('createHeading')} note={<p>{t('createIntro')}</p>}>
            <CreateOrgForm />
          </Section>
          <Section title={t('allHeading', { count: all.length })} note={<p>{t('allIntro')}</p>}>
            <ul className="rows">
              {all.map((org) => (
                <li
                  key={org.id}
                  className="row !flex-row flex-wrap items-center"
                >
                  <span className="grid min-w-0 gap-0.5">
                    <span className="row-title">{org.name}</span>
                    <span className="text-sm text-muted-foreground">
                      <span className="break-all font-mono">
                        {base}/o/{org.slug}
                      </span>
                      , {t('memberCount', { count: org.memberCount })}
                    </span>
                  </span>
                  {mineIds.has(org.id) ? null : (
                    <span className="ml-auto text-sm text-muted-foreground">{t('notMember')}</span>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        </>
      ) : null}
    </div>
  );
}
