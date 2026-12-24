import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { Section } from '@/components/ui/section';
import type { Backlink } from '@/lib/pages/backlinks';
import { spacePageHref } from '@/lib/spaces/urls';

const SHOWN = 8;

/** The pages that link here. Nothing is said when there are none. */
export async function BacklinksSection({ links, spaceKey }: { links: Backlink[]; spaceKey: string }) {
  if (links.length === 0) return null;
  const t = await getTranslations('pages');
  const row = (link: Backlink) => (
    <li key={link.pageId} className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-border py-2.5">
      <Link href={spacePageHref(link.spaceKey, link.pageId)} className="tlink min-w-0 [overflow-wrap:anywhere]">
        {link.title}
      </Link>
      <span className="text-sm text-muted-foreground">
        {[link.spaceKey === spaceKey ? null : link.spaceName, link.archived ? t('backlinkArchived') : null]
          .filter(Boolean)
          .join(', ')}
      </span>
    </li>
  );
  // One more than fits is shown rather than hidden behind a click.
  const head = links.length > SHOWN + 1 ? links.slice(0, SHOWN) : links;
  const rest = links.slice(head.length);
  return (
    <Section title={t('backlinks', { count: links.length })} note={<p>{t('backlinksNote')}</p>}>
      <ul className="rows">{head.map(row)}</ul>
      {rest.length > 0 ? (
        <details>
          <summary className="cursor-pointer py-3 text-sm font-semibold">{t('backlinksAll', { count: links.length })}</summary>
          <ul className="rows">{rest.map(row)}</ul>
        </details>
      ) : null}
    </Section>
  );
}
