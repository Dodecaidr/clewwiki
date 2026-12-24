import Link from 'next/link';

export interface Crumb {
  label: string;
  href?: string;
}

/**
 * Space / parent. The page itself is the title right below and is not repeated:
 * a last crumb without a link is left out. On a phone only the step back is shown.
 */
export function Breadcrumbs({ items, label }: { items: Crumb[]; label: string }) {
  const way = items.filter((item): item is Crumb & { href: string } => item.href !== undefined);
  const back = way.at(-1);
  if (!back) return null;
  return (
    <nav aria-label={label} className="min-w-0 max-w-full text-sm text-muted-foreground max-sm:min-w-20 max-sm:flex-1 max-sm:text-base max-sm:text-foreground">
      <ol className="flex flex-wrap items-center gap-x-1.5 max-sm:hidden">
        {way.map((item, index) => (
          <li key={`${index}-${item.href}`} className="flex min-w-0 max-w-full items-center gap-1.5">
            {index > 0 ? <span aria-hidden>/</span> : null}
            <Link href={item.href} className="tlink truncate py-1 hover:text-foreground">
              {item.label}
            </Link>
          </li>
        ))}
      </ol>
      <Link href={back.href} className="flex min-h-11 min-w-0 items-center gap-1 sm:hidden">
        <span aria-hidden>‹</span>
        <span className="tlink truncate">{back.label}</span>
      </Link>
    </nav>
  );
}
