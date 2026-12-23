import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { UploadSkillForm } from './upload-form';
import { Alert } from '@/components/ui/card';
import { loginHref } from '@/lib/login-href';
import { canWriteSpace } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';
import { spaceHref } from '@/lib/spaces/urls';
import { findSpaceByKey } from '@/lib/spaces/visibility';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('skills');
  return { title: t('uploadTitle') };
}

/** A skill as an archive: a new one, or the next version of the one named by `?slug=`. */
export default async function UploadSkillPage({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<{ slug?: string }>;
}) {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }
  const space = await findSpaceByKey(session, (await params).key);
  if (!space) {
    notFound();
  }

  // A viewer has no business on a screen that writes. The action behind it
  // would refuse them anyway; this saves them filling in a form to find out.
  if (!canWriteSpace(session, space.id)) {
    redirect(spaceHref(space.key));
  }

  const t = await getTranslations('skills');
  const slug = (await searchParams).slug;

  if (space.archivedAt !== null) {
    return (
      <div className="grid gap-6">
        <h1 className="text-2xl font-semibold tracking-tight">{t('uploadTitle')}</h1>
        <Alert tone="info">{t('archivedNoNewSkills')}</Alert>
      </div>
    );
  }

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{t('uploadTitle')}</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">{t('uploadIntro')}</p>
      </div>
      <UploadSkillForm spaceKey={space.key} slug={slug} />
    </div>
  );
}
