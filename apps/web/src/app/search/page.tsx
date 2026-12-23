import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';
import type { PageKind } from '@clewwiki/db';

import { SpaceFilterSelect } from '@/components/space-filter';
import { Card, CardBody } from '@/components/ui/card';
import { Input } from '@/components/ui/field';
import { Button, buttonVariants } from '@/components/ui/button';
import { searchFileNames } from '@/lib/files/service';
import { loginHref } from '@/lib/login-href';
import { searchPages } from '@/lib/pages/service';
import type { MarkedText } from '@/lib/pages/service';
import { canWriteSpace } from '@/lib/roles';
import { getSessionContext } from '@/lib/session';
import { newSpacePageHref, spaceFileHref, spacePageHref } from '@/lib/spaces/urls';
import { cn, formatDateTime } from '@/lib/utils';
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
  const format = await getFormatter();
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
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">{t('title')}</h1>

      <form action="/search" method="get" role="search" className="flex flex-wrap gap-2">
        <label htmlFor="q" className="sr-only">
          {t('label')}
        </label>
        <Input
          id="q"
          name="q"
          type="search"
          defaultValue={query}
          placeholder={t('placeholder')}
          maxLength={200}
          autoFocus={query === ''}
          className="max-w-md"
        />
        <SpaceFilterSelect
          id="search-space"
          label={t('spaceFilter')}
          allLabel={t('allSpaces')}
          spaces={spaces.map((space) => ({ key: space.key, name: space.name }))}
          value={selected?.key ?? ''}
        />
        {kind ? <input type="hidden" name="kind" value={kind} /> : null}
        <Button type="submit">{t('submit')}</Button>
      </form>

      {query === '' ? null : (
        <nav aria-label={t('kindFilter')} className="flex flex-wrap gap-2 text-sm">
          {([null, ...KINDS] as const).map((value) => (
            <Link
              key={value ?? 'all'}
              href={href({ kind: value })}
              aria-current={value === kind ? 'true' : undefined}
              className={cn(
                'inline-flex min-h-8 items-center rounded-full border px-3 max-lg:min-h-11',
                value === kind ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-secondary',
              )}
            >
              {value === null ? t('kindAll') : tp(`kind_${value}`)}
            </Link>
          ))}
        </nav>
      )}

      {query === '' ? null : results.length === 0 ? (
        <Card>
          <CardBody className="grid gap-3 text-sm">
            <p>{t(files.length > 0 ? 'filesOnly' : 'noResults', { query })}</p>
            <div className="flex flex-wrap gap-2 empty:hidden">
              {selected || kind ? (
                <Link href={href({ space: null, kind: null })} className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'max-lg:h-11')}>
                  {t('searchEverywhere')}
                </Link>
              ) : null}
              {createIn ? (
                <Link
                  href={`${newSpacePageHref(createIn.key)}?title=${encodeURIComponent(query)}`}
                  className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'h-auto min-h-8 whitespace-normal py-1.5 max-lg:min-h-11')}
                >
                  {t('createPage', { title: query })}
                </Link>
              ) : null}
            </div>
          </CardBody>
        </Card>
      ) : (
        <div className="grid gap-3">
          <p className="text-sm text-muted-foreground">
            {results.some((hit) => hit.partial) ? `${t('partial', { query })} ` : ''}
            {found.length > SHOWN ? t('resultsFirst', { count: SHOWN }) : t('resultCount', { count: results.length })}
          </p>
          <ul className="grid gap-4">
            {results.map((hit) => (
              <li key={hit.pageId} className="grid gap-1">
                <Link
                  href={spacePageHref(hit.spaceKey, hit.pageId)}
                  className="font-medium underline-offset-2 hover:underline"
                >
                  <Marked pieces={hit.marked.title} />
                </Link>
                <span className="font-mono text-xs text-muted-foreground">
                  {hit.spaceName} · {hit.path}
                </span>
                {/* Rendered as text, never as markup: a snippet is a fragment
                    of stored page content, not a piece of the interface. */}
                <p className="max-w-2xl text-sm text-muted-foreground [overflow-wrap:anywhere]">
                  <Marked pieces={hit.marked.snippet.map(withoutMarkup)} />
                </p>
                <span className="text-xs text-muted-foreground">
                  {tp(`kind_${hit.kind}`)} · {formatDateTime(format, hit.updatedAt)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {files.length > 0 ? (
        <section className="grid gap-3" aria-labelledby="found-files">
          <h2 id="found-files" className="text-lg font-semibold">
            {t('filesHeading')}
          </h2>
          <ul className="grid gap-3">
            {files.map((file) => {
              const space = spaceOf.get(file.spaceId);
              return space ? (
                <li key={file.id} className="grid gap-1">
                  <Link href={spaceFileHref(space.key, file.id)} className="break-all font-medium underline-offset-2 hover:underline">
                    {file.name}
                  </Link>
                  <span className="text-xs text-muted-foreground">
                    {space.name}
                    {file.folder === '' ? null : ` · ${file.folder}`}
                    {file.pageTitle === null ? null : ` · ${t('fileOfPage', { title: file.pageTitle })}`} ·{' '}
                    {formatDateTime(format, file.updatedAt)}
                  </span>
                </li>
              ) : null;
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

/** The signs of headings, bold text and table rules say nothing in an excerpt. */
function withoutMarkup(piece: MarkedText[number]): MarkedText[number] {
  const text = piece.text
    .replace(/\|(?:\s*:?-{3,}:?\s*\|)+/g, ' ')
    .replace(/(^|\s)#{1,6}(?=\s)/g, '$1')
    .replaceAll('**', '')
    .replace(/\s+/g, ' ');
  return { ...piece, text };
}

function Marked({ pieces }: { pieces: MarkedText }) {
  return pieces.map((piece, index) =>
    piece.hit ? (
      <mark key={index} className="rounded-xs bg-warning/30 px-0.5 text-foreground">
        {piece.text}
      </mark>
    ) : (
      piece.text
    ),
  );
}
