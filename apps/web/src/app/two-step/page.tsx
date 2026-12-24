import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { signOutAction } from '@/app/actions';
import { TwoStepSetup } from '@/app/settings/account/two-step';
import { SignIn } from '@/components/sign-in';
import { Button } from '@/components/ui/button';
import { loginHref } from '@/lib/login-href';
import { getAccountSession, getSessionContext } from '@/lib/session';
import { listMembershipsForUser } from '@/lib/workspace';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('twoStepRule');
  return { title: t('title') };
}

/** Where a member lands whose organization asks for a second step they have not set up. */
export default async function TwoStepRequiredPage() {
  const account = await getAccountSession();
  if (!account) redirect(await loginHref());
  if (await getSessionContext()) redirect('/');

  const t = await getTranslations('twoStepRule');
  const tc = await getTranslations('common');
  const others = (await listMembershipsForUser(account.userId)).length > 1;

  return (
    <SignIn title={t('title')} lead={t('lead', { org: account.workspace.name })}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <TwoStepSetup email={account.email} />
        <div className="flex flex-wrap items-center gap-4 border-t border-border pt-4">
          {others ? (
            <Link href="/orgs" className="tlink text-sm">
              {t('otherOrg')}
            </Link>
          ) : null}
          <form action={signOutAction}>
            <Button type="submit" variant="outline" size="sm">
              {tc('signOut')}
            </Button>
          </form>
        </div>
      </div>
    </SignIn>
  );
}
