import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';

import { inboxItemHref } from '@/lib/inbox/serialize';
import type { InboxItem } from '@/lib/inbox/service';
import { plainMentions } from '@/lib/mentions/parse';
import { cn, formatDateTime } from '@/lib/utils';

/** One line of the inbox, the same on its own page and on the front page. */
export async function InboxEntry({ item }: { item: InboxItem }) {
  const t = await getTranslations('inbox');
  const format = await getFormatter();
  return (
    <li
      className={cn(
        'grid gap-1 rounded-(--radius-base) border px-4 py-3',
        item.unread ? 'border-foreground/30 bg-secondary' : 'border-border',
      )}
    >
      <span className="text-xs text-muted-foreground">
        {item.unread ? <strong className="font-semibold text-foreground">{t('unread')} · </strong> : null}
        {/* Message keys cannot hold a dot: it would read as nesting. */}
        {t(
          `kind_${item.kind.replace('.', '_')}${
            item.kind === 'discussion.resolved' || item.kind === 'review.decided' ? `_${item.decision}` : ''
          }`,
          {
            who: item.by?.label ?? '',
            file: item.file?.name ?? '',
            version: item.file?.version ?? item.changes?.version ?? 0,
            count: item.changes?.count ?? 0,
          },
        )}
        {item.by?.type === 'agent' ? ` · ${t('agent')}` : ''}
      </span>
      <Link href={inboxItemHref(item)} className="font-medium underline-offset-2 hover:underline">
        {item.title}
      </Link>
      {/* Rendered as text, never as markup: an excerpt is somebody's stored
          words, not a piece of the interface. */}
      {item.excerpt ? (
        <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{plainMentions(item.excerpt)}</p>
      ) : null}
      <span className="font-mono text-xs text-muted-foreground">
        {item.space.key} · {formatDateTime(format, item.at)}
      </span>
    </li>
  );
}
