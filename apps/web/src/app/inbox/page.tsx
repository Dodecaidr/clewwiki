import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { InboxEntry } from '@/components/inbox-entry';
import { Button } from '@/components/ui/button';
import { Card, CardBody } from '@/components/ui/card';
import { loginHref } from '@/lib/login-href';
import { getInbox } from '@/lib/inbox/service';
import { getSessionContext } from '@/lib/session';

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

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">{t('title')}</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">{t('intro')}</p>
          <details className="max-w-2xl text-sm text-muted-foreground">
            <summary className="cursor-pointer">{t('whatHeading')}</summary>
            <p className="mt-2">{t('what')}</p>
          </details>
        </div>
        {inbox.unread > 0 ? (
          <form action={markInboxReadAction}>
            <input type="hidden" name="upTo" value={renderedAt.toISOString()} />
            <Button type="submit" variant="outline" size="sm">
              {t('markRead')}
            </Button>
          </form>
        ) : null}
      </div>

      {inbox.items.length === 0 ? (
        <Card>
          <CardBody className="text-sm text-muted-foreground">{t('empty')}</CardBody>
        </Card>
      ) : (
        <ul className="grid gap-3">
          {inbox.items.map((item) => (
            <InboxEntry key={`${item.kind}:${item.id}`} item={item} />
          ))}
        </ul>
      )}
    </div>
  );
}
