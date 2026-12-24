import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';
import type { PageKind } from '@clewwiki/db';

import { SpaceFilterSelect } from '@/components/space-filter';
import { Button, buttonVariants } from '@/components/ui/button';
import { Section } from '@/components/ui/section';
import { When } from '@/components/when';
import { Who } from '@/components/who';
import { searchFileNames } from '@/lib/files/service';
import { loginHref } from '@/lib/login-href';
import { searchPages } from '@/lib/pages/service';
import type { MarkedText } from '@/lib/pages/service';
import { resolveActors } from '@/lib/reviews/service';
import { canWriteSpace } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';
import { newSpacePageHref, spaceFileHref, spacePageHref } from '@/lib/spaces/urls';
import { cn } from '@/lib/utils';
import { findSpaces } from '@/lib/spaces/visibility';

export const dynamic = 'force-dynamic';

const SHOWN = 25;
const KINDS: PageKind[] = ['human', 'technical'];

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('search');
  return { title: t('title') };
}

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; space?: string; kind?: string }>;
}) {
  const session = await getSessionContext();
  if (!session) {
    redirect(await loginHref());
  }

  const t = await getTranslations('search');
  const tp = await getTranslations('pages');
  const params = await searchParams;
  const query = params.q?.trim() ?? '';
  const requested = params.space?.trim().toUpperCase() ?? '';

  const spaces = await findSpaces(session, { includeArchived: true });
  const selected = spaces.find((space) => space.key === requested) ?? null;
  // "All spaces" is every space in use; an archived one is searched when it is
  // picked by name.
  const spaceIds = selected
    ? [selected.id]
    : spaces.filter((space) => space.archivedAt === null).map((space) => space.id);

  const kind = KINDS.find((value) => value === params.kind) ?? null;
  // One more than is shown, to know whether there is more.
  const found =
    query === ''
      ? []
      : await searchPages(session.workspace.id, { query, spaceIds, limit: SHOWN + 1, ...(kind ? { kind } : {}) });
  const results = found.slice(0, SHOWN);
  const nameOf = await resolveActors(session.workspace.id, results.map((hit) => hit.updatedBy));
  // A file is for nobody in particular: with that filter on, only pages are meant.
  const files = query === '' || kind ? [] : await searchFileNames(session.workspace.id, spaceIds, query, 10);
  const spaceOf = new Map(spaces.map((space) => [space.id, space]));
  const href = (change: { space?: null; kind?: PageKind | null }): string => {
    const next = new URLSearchParams({ q: query });
    if (selected && change.space !== null) next.set('space', selected.key);
    const nextKind = change.kind === undefined ? kind : change.kind;
    if (nextKind) next.set('kind', nextKind);
    return `/search?${next.toString()}`;
  };
  // Offered where it would go: the space being searched, or the only one there is.
  const writable = (selected ? [selected] : spaces).filter(
    (space) => space.archivedAt === null && canWriteSpace(session, space.id),
  );
  const createIn = writable.length === 1 ? writable[0] : null;

  return (
    <div>
      <h1 className="mb-1 text-sm font-semibold text-muted-foreground">{t('title')}</h1>

      <form action="/search" method="get" role="search">
        <div className="flex items-end gap-4 max-sm:gap-2">
          <label htmlFor="q" className="sr-only">
            {t('label')}
          </label>
          <input
            id="q"
            name="q"
            type="search"
            defaultValue={query}
            placeholder={t('typeHere')}
            maxLength={200}
            autoFocus={query === ''}
            className="h1m min-w-0 flex-1 border-b-[3px] border-foreground bg-transparent pt-1 pb-2 placeholder:text-muted-foreground"
          />
          <Button type="submit">{t('submit')}</Button>
        </div>
        <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
          <SpaceFilterSelect
            id="search-space"
            label={t('spaceFilter')}
            allLabel={t('allSpaces')}
            spaces={spaces.map((space) => ({ key: space.key, name: space.name }))}
            value={selected?.key ?? ''}
          />
          {kind ? <input type="hidden" name="kind" value={kind} /> : null}
          {query === '' ? null : (
            <nav aria-label={t('kindFilter')} className="seg">
              {([null, ...KINDS] as const).map((value) => (
                <Link key={value ?? 'all'} href={href({ kind: value })} aria-current={value === kind ? 'true' : undefined}>
                  {value === null ? t('kindAll') : tp(`kind_${value}`)}
                </Link>
              ))}
            </nav>
          )}
          {results.length > 0 ? (
            <p className="ml-auto text-sm text-muted-foreground">
              {found.length > SHOWN ? t('resultsFirst', { count: SHOWN }) : t('resultCount', { count: results.length })}
            </p>
          ) : null}
        </div>
      </form>

      {query === '' ? null : results.length === 0 ? (
        <div className="sec mt-6">
          <div className="col-span-full grid max-w-[44rem] gap-4">
            <p className="text-lg">{t(files.length > 0 ? 'filesOnly' : 'noResults', { query })}</p>
            <div className="flex flex-wrap gap-2 empty:hidden">
              {selected || kind ? (
                <Link href={href({ space: null, kind: null })} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                  {t('searchEverywhere')}
                </Link>
              ) : null}
              {createIn ? (
                <Link
                  href={`${newSpacePageHref(createIn.key)}?title=${encodeURIComponent(query)}`}
                  className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'h-auto py-1.5 whitespace-normal')}
                >
                  {t('createPage', { title: query })}
                </Link>
              ) : null}
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-6 border-t-2 border-foreground">
          {results.some((hit) => hit.partial) ? <p className="band mt-4">{t('partial', { query })}</p> : null}
          <ul className="rows pt-3">
            {results.map((hit) => {
              const by = nameOf(hit.updatedBy);
              return (
                <li key={hit.pageId} className="row found">
                  <div className="grid content-start justify-items-start gap-1 text-sm text-muted-foreground">
                    <span className="[overflow-wrap:anywhere]">{hit.spaceName}</span>
                    <Who type={by.type} id={by.id} name={by.label}>
                      <When at={hit.updatedAt} />
                    </Who>
                    <span>{tp(`kind_${hit.kind}`)}</span>
                  </div>
                  <div className="min-w-0">
                    <Link href={spacePageHref(hit.spaceKey, hit.pageId)} className="row-title cover">
                      <Marked pieces={hit.marked.title} />
                    </Link>
                    {/* Rendered as text, never as markup: a snippet is a fragment
                        of stored page content, not a piece of the interface. */}
                    <p className="mt-1 line-clamp-3 max-w-[44rem] text-base [overflow-wrap:anywhere]">
                      <Marked pieces={hit.marked.snippet.map(withoutMarkup)} />
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {files.length > 0 ? (
        <Section titleId="found-files" title={t('filesHeading')} className="mt-6">
          <ul className="rows">
            {files.map((file) => {
              const space = spaceOf.get(file.spaceId);
              return space ? (
                <li key={file.id} className="row">
                  <div>
                    <Link href={spaceFileHref(space.key, file.id)} className="row-title cover">
                      {file.name}
                    </Link>
                    <p className="text-sm text-muted-foreground">
                      {space.name}
                      {file.folder === '' ? null : ` / ${file.folder}`}
                      {file.pageTitle === null ? null : `, ${t('fileOfPage', { title: file.pageTitle })}`}
                    </p>
                  </div>
                  <span className="shrink-0 text-sm text-muted-foreground">
                    <When at={file.updatedAt} />
                  </span>
                </li>
              ) : null;
            })}
          </ul>
        </Section>
      ) : null}
    </div>
  );
}

/** The signs of headings, bold text and table rules say nothing in an excerpt. */
function withoutMarkup(piece: MarkedText[number]): MarkedText[number] {
  const text = piece.text
    .replace(/\|(?:\s*:?-{3,}:?\s*\|)+/g, ' ')
    .replace(/(^|\s)#{1,6}(?=\s)/g, '$1')
    .replace(/\s*(?:\|\s*)+/g, ' · ')
    .replaceAll('**', '')
    .replace(/\s+/g, ' ');
  return { ...piece, text };
}

function Marked({ pieces }: { pieces: MarkedText }) {
  return pieces.map((piece, index) =>
    piece.hit ? (
      <mark key={index} className="bg-highlight px-0.5 text-foreground">
        {piece.text}
      </mark>
    ) : (
      piece.text
    ),
  );
}
