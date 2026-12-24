import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { PageHead } from '@/components/page-head';
import { PageForm } from '@/app/pages/page-form';
import { UnsavedTexts } from '@/app/pages/unsaved-texts';
import { buttonVariants } from '@/components/ui/button';
import { Alert } from '@/components/ui/card';
import { Section } from '@/components/ui/section';
import { holderName } from '@/lib/collab/label';
import { loginHref } from '@/lib/login-href';
import { canWriteSpace } from '@/lib/roles';
import { getActiveClaimsForPage } from '@/lib/claims/service';
import { roomParticipants } from '@/lib/collab/rooms';
import { listUnsavedTexts, setAsideOutdated } from '@/lib/collab/unsaved';
import { lastSegment } from '@/lib/pages/paths';
import { getPageTree } from '@/lib/pages/service';
import { getSessionContext } from '@/lib/session';
import { flattenTree, subtreeIds } from '@/lib/spaces/tree';
import { spaceHref, spacePageEditHref, spacePageHref } from '@/lib/spaces/urls';
import { formatDateTime } from '@/lib/utils';
import { assertSameWorkspace } from '@/lib/workspace';
import { findPage, findSpaceById } from '@/lib/spaces/visibility';
import { PresenceHeartbeat } from '@/components/presence-heartbeat';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ key: string; id: string }> };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations('editor');
  const session = await getSessionContext();
  const { id } = await params;
  const page = session && UUID_PATTERN.test(id) ? await findPage(session, id) : null;
  return { title: page ? t('editOf', { title: page.title }) : t('editTitle') };
}

export default async function EditPage({ params }: Props) {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }

  const { key, id } = await params;
  if (!UUID_PATTERN.test(id)) {
    notFound();
  }

  const page = await findPage(session, id);
  if (!page) {
    notFound();
  }
  assertSameWorkspace(session.workspace.id, page.workspaceId);
  const space = await findSpaceById(session, page.spaceId);
  if (!space) {
    notFound();
  }

  // A viewer has no business on a screen that writes. The action behind it
  // would refuse them anyway; this saves them filling in a form to find out.
  if (!canWriteSpace(session, space.id)) {
    redirect(spaceHref(space.key));
  }
  if (key !== space.key) {
    redirect(spacePageEditHref(space.key, page.id));
  }
  // Read, not edited: the page itself says so and offers to take it out.
  if (page.archivedAt !== null) redirect(spacePageHref(space.key, page.id));

  const t = await getTranslations('editor');
  const format = await getFormatter();
  const [tree, activeClaims] = await Promise.all([
    getPageTree(session.workspace.id, space.id),
    getActiveClaimsForPage(session.workspace.id, page.id),
  ]);

  // Whoever holds the page decides whether this screen is an editor at all.
  // The form takes its own lease when it mounts and would find this out a
  // moment later anyway; deciding here means the author is told before typing
  // rather than after.
  // A live editing session holds the page under an identity of its own, and it
  // is exactly the claim this person is about to edit under: opening the editor
  // joins the session instead of being turned away by it.
  const sessionHolder = `collab:${page.id}`;
  const heldByOther = activeClaims.find(
    (claim) =>
      claim.holderId !== sessionHolder &&
      (claim.holderType !== 'user' || claim.holderId !== session.userId),
  );

  if (heldByOther) {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <PageHead title={t('editTitle')} />
        <Alert tone="error">
          {t('claimHeldByOther', {
            name: holderName(heldByOther.holderLabel),
            since: formatDateTime(format, heldByOther.createdAt) ?? '—',
          })}
        </Alert>
        <Section title={page.title}>
          <div className="grid justify-items-start gap-4">
            <p className="text-sm text-muted-foreground">{t('claimBlockedHint')}</p>
            <Link
              href={spacePageHref(space.key, page.id)}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              {t('claimReadOnly')}
            </Link>
          </div>
        </Section>
      </div>
    );
  }

  // An open session looks after its own text; without one, what was typed over
  // an older version of the page is set aside here, before the editor asks for it.
  if (roomParticipants(page.id).length === 0) await setAsideOutdated(page);
  const unsaved = await listUnsavedTexts(page);

  // A page cannot move below itself; the service refuses that too, and the
  // picker simply does not offer it.
  const excluded = subtreeIds(tree, page.id);

  return (
    <div>
      <PresenceHeartbeat pageId={page.id} mode="editing" />
      <h1 className="sr-only">{t('editOf', { title: page.title })}</h1>
      <PageForm
        mode="edit"
        spaceKey={space.key}
        spaceName={space.name}
        notice={unsaved.length > 0 ? <UnsavedTexts pageId={page.id} texts={unsaved} /> : null}
        cancelHref={spacePageHref(space.key, page.id)}
        parents={flattenTree(tree).filter((entry) => !excluded.has(entry.id))}
        initial={{
          pageId: page.id,
          // Carried through the form so the save is refused if someone
          // else writes to the page while it is open.
          baseContentHash: page.contentHash,
          version: page.version,
          title: page.title,
          segment: lastSegment(page.path),
          parentId: page.parentId ?? '',
          kind: page.kind,
          summary: page.summary ?? '',
          body: page.body,
        }}
      />
    </div>
  );
}
