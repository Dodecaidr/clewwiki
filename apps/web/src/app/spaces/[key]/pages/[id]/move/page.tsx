import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { PageHead } from '@/components/page-head';
import { buttonVariants } from '@/components/ui/button';
import { Field, Select } from '@/components/ui/field';
import { Section } from '@/components/ui/section';
import { loginHref } from '@/lib/login-href';
import { canDeleteInSpace, canWriteSpace } from '@/lib/roles';
import { lastSegment } from '@/lib/pages/paths';
import { getPageTree } from '@/lib/pages/service';
import { getSessionContext } from '@/lib/session';
import { normalizeSpaceKey } from '@/lib/spaces/keys';
import { flattenTree, parentsIn, subtreeIds } from '@/lib/spaces/tree';
import { spaceHref, spacePageHref, spacePageMoveHref } from '@/lib/spaces/urls';
import { findPage, findSpaceById, findSpaces } from '@/lib/spaces/visibility';
import { assertSameWorkspace } from '@/lib/workspace';

import { MovePageForm } from './move-form';
import { PlacePageForm } from './place-form';

export const dynamic = 'force-dynamic';

type Props = {
  params: Promise<{ key: string; id: string }>;
  searchParams: Promise<{ to?: string | string[] }>;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('movePage');
  return { title: t('title') };
}

/**
 * Where a page goes: another place in its own space, which is what the screen
 * opens with, or another space. Choosing the space is a GET that comes back
 * here, and only then is that space's tree read and offered.
 */
export default async function MovePage({ params, searchParams }: Props) {
  const session = await getSessionContext();
  if (!session) redirect(await loginHref());

  const { key, id } = await params;
  if (!UUID_PATTERN.test(id)) notFound();

  const page = await findPage(session, id);
  if (!page) notFound();
  assertSameWorkspace(session.workspace.id, page.workspaceId);
  const space = await findSpaceById(session, page.spaceId);
  if (!space) notFound();

  // A viewer has no business on a screen that writes. The action behind it
  // would refuse them anyway; this saves them filling in a form to find out.
  if (!canWriteSpace(session, space.id)) {
    redirect(spacePageHref(space.key, page.id));
  }
  if (page.archivedAt !== null || space.archivedAt !== null) redirect(spacePageHref(space.key, page.id));

  const { to } = await searchParams;
  const wanted = typeof to === 'string' ? normalizeSpaceKey(to) : '';
  if (key !== space.key) redirect(spacePageMoveHref(space.key, page.id, wanted || undefined));

  const t = await getTranslations('movePage');
  const ts = await getTranslations('spaces');

  // Only spaces this person can write in, and only ones that still take pages.
  // Taking a page out of a space asks for what deleting it there does; without
  // that, it can still be put elsewhere in its own space.
  const mayTakeOut = canDeleteInSpace(session, space.id);
  const others = (await findSpaces(session)).filter(
    (candidate) =>
      mayTakeOut && candidate.id !== space.id && candidate.archivedAt === null && canWriteSpace(session, candidate.id),
  );
  const candidates = [space, ...others];
  const target = others.find((candidate) => candidate.key === wanted) ?? null;

  const [sourceTree, targetTree] = await Promise.all([
    getPageTree(session.workspace.id, space.id),
    target ? getPageTree(session.workspace.id, target.id) : Promise.resolve([]),
  ]);
  const inside = subtreeIds(sourceTree, page.id);
  const below = inside.size - 1;
  const parentOf = parentsIn(sourceTree);
  const backHref = spacePageHref(space.key, page.id);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHead title={t('title')} crumbsLabel={ts('breadcrumbLabel')} crumbs={[{ label: space.name, href: spaceHref(space.key) }, { label: page.title, href: spacePageHref(space.key, page.id) }, { label: t('title') }]} />
      <Section title={page.title}>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
          <p className="text-sm text-muted-foreground">
            {t('summary', { space: space.name, path: page.path, below })}
          </p>

          {/* The hint sits under the row, not inside the field, so the button
              lines up with the select rather than with the hint. */}
          {others.length === 0 ? null : (
            <form method="get" className="grid gap-1.5">
              <div className="grid gap-3 sm:grid-cols-[minmax(0,35rem)_auto] sm:items-end sm:justify-start">
                <Field label={t('space')} htmlFor="to">
                  <Select id="to" name="to" defaultValue={(target ?? space).key}>
                    {candidates.map((candidate) => (
                      <option key={candidate.id} value={candidate.key}>
                        {`${candidate.name} (${candidate.key})`}
                      </option>
                    ))}
                  </Select>
                </Field>
                <button type="submit" className={buttonVariants({ variant: 'outline' })}>
                  {t('chooseSpace')}
                </button>
              </div>
              <p className="text-sm text-muted-foreground">{t('spaceHint')}</p>
            </form>
          )}
          {target ? (
            <MovePageForm
              pageId={page.id}
              spaceKey={target.key}
              spaceName={target.name}
              segment={lastSegment(page.path)}
              parents={flattenTree(targetTree)}
              cancelHref={backHref}
            />
          ) : (
            <PlacePageForm
              pageId={page.id}
              segment={lastSegment(page.path)}
              parentId={page.parentId}
              nodes={flattenTree(sourceTree)
                .filter((entry) => !inside.has(entry.id) || entry.id === page.id)
                .map((entry) => ({ ...entry, parentId: parentOf.get(entry.id) ?? null }))}
              cancelHref={backHref}
            />
          )}
        </div>
      </Section>
    </div>
  );
}
