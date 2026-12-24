import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { ConfirmPageButton } from '@/components/confirm-page-button';
import { When } from '@/components/when';
import { Who } from '@/components/who';
import { listStalePages } from '@/lib/pages/freshness';
import { spaceChangesHref, spacePageHref } from '@/lib/spaces/urls';

const PERIODS = [90, 180, 365] as const;
const ROWS = 100;

/** Pages of the space nobody has written or confirmed for long. */
export async function OldPages({
  workspaceId,
  space,
  days: wanted,
  mayWrite,
}: {
  workspaceId: string;
  space: { id: string; key: string };
  days: string | undefined;
  mayWrite: boolean;
}) {
  const t = await getTranslations('oldPages');
  const days = PERIODS.find((period) => String(period) === wanted) ?? 180;
  const rows = await listStalePages({ workspaceId, spaceId: space.id, days, limit: ROWS });
  return (
    <div className="border-t-2 border-foreground pt-5">
      <p className="max-w-[44rem]">{t('intro')}</p>
      <nav aria-label={t('periodLabel')} className="seg my-5">
        {PERIODS.map((period) => (
          <Link
            key={period}
            href={`${spaceChangesHref(space.key, 'old')}&days=${period}`}
            aria-current={days === period ? 'page' : undefined}
          >
            {t(`period_${period}`)}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? <p className="text-lg">{t('empty')}</p> : null}
      <ul className="rows">
        {rows.map((row) => (
          <li key={row.id} className="row">
            <div>
              <Link href={spacePageHref(space.key, row.id)} className="row-title">
                {row.title}
              </Link>
              <Who type={row.by.type} id={row.by.id} name={row.by.label} className="mt-1 flex">
                <When at={row.at} />
              </Who>
              {row.confirmedAt ? (
                <p className="mt-1 text-sm text-muted-foreground">
                  {t('confirmedBefore')} <When at={row.confirmedAt} />
                </p>
              ) : null}
            </div>
            {mayWrite ? <ConfirmPageButton pageId={row.id} version={row.version} title={row.title} /> : null}
          </li>
        ))}
      </ul>
      {rows.length === ROWS ? <p className="mt-4 text-sm text-muted-foreground">{t('more', { count: ROWS })}</p> : null}
    </div>
  );
}
