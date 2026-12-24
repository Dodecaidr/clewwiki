import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { When } from '@/components/when';
import { Who } from '@/components/who';
import { inboxItemHref } from '@/lib/inbox/serialize';
import type { InboxItem } from '@/lib/inbox/service';
import { plainMentions } from '@/lib/mentions/parse';

/** One line of the inbox, the same on its own page and on the front page. */
export async function InboxEntry({ item, space }: { item: InboxItem; space?: string }) {
  const t = await getTranslations('inbox');
  return (
    <li className="row">
      <div>
        <Link href={inboxItemHref(item)} className="row-title cover">
          {item.title}
        </Link>
        <p className="mt-0.5 text-sm text-muted-foreground [overflow-wrap:anywhere]">
          {space ?? item.space.key}:{' '}
          {/* Message keys cannot hold a dot: it would read as nesting. */}
          {t(
            `kind_${item.kind.replace('.', '_')}${
              item.kind === 'discussion.resolved' || item.kind === 'review.decided' ? `_${item.decision}` : ''
            }`,
            {
              file: item.file?.name ?? '',
              version: item.file?.version ?? item.changes?.version ?? 0,
              count: item.changes?.count ?? 0,
            },
          )}
        </p>
        {/* Rendered as text, never as markup: an excerpt is somebody's stored
            words, not a piece of the interface. */}
        {item.excerpt ? <p className="mt-1 text-base [overflow-wrap:anywhere]">{plainMentions(item.excerpt)}</p> : null}
      </div>
      {item.by ? (
        <Who type={item.by.type} name={item.by.label} className="shrink-0">
          <When at={item.at} />
        </Who>
      ) : (
        <span className="shrink-0 text-sm text-muted-foreground">
          <When at={item.at} />
        </span>
      )}
    </li>
  );
}
