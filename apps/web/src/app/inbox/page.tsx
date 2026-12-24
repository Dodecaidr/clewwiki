import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { InboxEntry } from '@/components/inbox-entry';
import { Button } from '@/components/ui/button';
import { PageHead } from '@/components/page-head';
import { Section } from '@/components/ui/section';
import { loginHref } from '@/lib/login-href';
import { getInbox } from '@/lib/inbox/service';
import { getSessionContext } from '@/lib/session';
import { findSpaces } from '@/lib/spaces/visibility';

import { markInboxReadAction } from './actions';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('inbox');
  return { title: t('title') };
}

export default async function InboxPage() {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }

  const t = await getTranslations('inbox');
  const renderedAt = new Date();
  const inbox = await getInbox({
    workspaceId: session.workspace.id,
    actor: { type: 'user', id: session.userId },
    spaceIds: session.spaceIds,
    limit: 50,
    now: renderedAt,
  });

  const nameOfSpace = new Map(
    (await findSpaces(session, { includeArchived: true })).map((space) => [space.id, space.name]),
  );
  const fresh = inbox.items.filter((item) => item.unread);
  const read = inbox.items.filter((item) => !item.unread);

  return (
    <div>
      <PageHead title={t('title')}>
        <div className="mt-6 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <details className="max-w-[44rem] text-base">
            <summary className="tlink inline-flex min-h-10 cursor-pointer items-center text-sm">{t('whatHeading')}</summary>
            <p className="mt-1">{t('what')}</p>
          </details>
          {fresh.length > 0 ? (
            <form action={markInboxReadAction}>
              <input type="hidden" name="upTo" value={renderedAt.toISOString()} />
              <Button type="submit" variant="outline" size="sm">
                {t('markRead')}
              </Button>
            </form>
          ) : null}
        </div>
      </PageHead>

      {inbox.items.length === 0 ? (
        <div className="sec">
          <p className="col-span-full max-w-[44rem] text-lg">{t('empty')}</p>
        </div>
      ) : null}
      {fresh.length > 0 ? (
        <Section titleId="new" title={t('newHeading', { count: fresh.length })}>
          <ul className="rows">
            {fresh.map((item) => (
              <InboxEntry key={`${item.kind}:${item.id}`} item={item} space={nameOfSpace.get(item.space.id)} />
            ))}
          </ul>
        </Section>
      ) : null}
      {read.length > 0 ? (
        <Section titleId="read" title={t('readHeading')} note={<p>{t('window')}</p>}>
          <ul className="rows">
            {read.map((item) => (
              <InboxEntry key={`${item.kind}:${item.id}`} item={item} space={nameOfSpace.get(item.space.id)} />
            ))}
          </ul>
        </Section>
      ) : null}
    </div>
  );
}
