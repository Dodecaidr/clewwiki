import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { ChangedSkills } from '@/components/changed-skills';
import { PageHead } from '@/components/page-head';
import { Button, buttonVariants } from '@/components/ui/button';
import { Field, Select } from '@/components/ui/field';
import { When } from '@/components/when';
import { Who } from '@/components/who';
import { loginHref } from '@/lib/login-href';
import { listChangedSkills } from '@/lib/skills/service';
import { listOpenSpaces, listPagesChangedSince } from '@/lib/pages/freshness';
import { getSessionContext } from '@/lib/session';
import { spacePageChangesHref, spacePageHref } from '@/lib/spaces/urls';

export const dynamic = 'force-dynamic';

const ROWS = 50;
const PERIODS = [7, 30] as const;

type Query = { days?: string; space?: string; author?: string; page?: string };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('whatChanged');
  return { title: t('title') };
}

/** What changed in every space somebody can see, for whoever was away a week or a month. */
export default async function WhatChangedPage({ searchParams }: { searchParams: Promise<Query> }) {
  const session = await getSessionContext();
  if (!session) redirect(await loginHref());

  const query = await searchParams;
  const t = await getTranslations('whatChanged');
  const tr = await getTranslations('reviews');
  const days = PERIODS.find((period) => String(period) === query.days) ?? 7;
  const author = query.author === 'agent' || query.author === 'user' ? query.author : undefined;
  const page = /^[1-9]\d{0,3}$/.test(query.page ?? '') ? Number(query.page) : 1;

  const spaces = await listOpenSpaces(session.workspace.id, session.spaceIds);
  const space = spaces.find((entry) => entry.key === query.space);
  const found = await listPagesChangedSince({
    workspaceId: session.workspace.id,
    spaceIds: space ? [space.id] : spaces.map((entry) => entry.id),
    days,
    authorType: author,
    limit: ROWS + 1,
    offset: (page - 1) * ROWS,
  });
  const rows = found.slice(0, ROWS);
  const skills =
    page > 1
      ? []
      : await listChangedSkills({
          workspaceId: session.workspace.id,
          spaceIds: space ? [space.id] : spaces.map((entry) => entry.id),
          days,
          authorType: author,
        });

  const href = (change: Partial<Record<keyof Query, string>>): string => {
    const next = new URLSearchParams();
    const all = { days: String(days), space: space?.key ?? '', author: author ?? '', ...change };
    for (const [name, value] of Object.entries(all)) if (value) next.set(name, value);
    return `/changes?${next}`;
  };

  return (
    <div>
      <PageHead title={t('title')} lead={t('intro')}>
        <div className="mt-6 flex flex-wrap items-end gap-x-6 gap-y-4">
          <nav aria-label={t('periodLabel')} className="seg [&>*]:min-h-10.5">
            {PERIODS.map((period) => (
              <Link key={period} href={href({ days: String(period) })} aria-current={days === period ? 'page' : undefined}>
                {t('period', { days: period })}
              </Link>
            ))}
          </nav>
          <form action="/changes" className="flex flex-wrap items-end gap-4">
            <input type="hidden" name="days" value={days} />
            <Field label={t('space')} htmlFor="changes-space">
              <Select id="changes-space" name="space" defaultValue={space?.key ?? ''}>
                <option value="">{t('everySpace')}</option>
                {spaces.map((entry) => (
                  <option key={entry.id} value={entry.key}>
                    {entry.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('author')} htmlFor="changes-author">
              <Select id="changes-author" name="author" defaultValue={author ?? ''}>
                <option value="">{tr('filterEveryone')}</option>
                <option value="user">{tr('filterPeople')}</option>
                <option value="agent">{tr('filterAgents')}</option>
              </Select>
            </Field>
            <Button type="submit" variant="outline">
              {t('show')}
            </Button>
          </form>
        </div>
      </PageHead>

      <div className="border-t-2 border-foreground pt-3">
        {rows.length === 0 ? <p className="text-lg">{t('empty', { days })}</p> : null}
        <ul className="rows">
          {rows.map((row) => {
            const [latest, ...others] = row.authors;
            const created = row.firstVersion === 1;
            return (
              <li key={row.id} className="row">
                <div>
                  <Link href={spacePageHref(row.space.key, row.id)} className="row-title">
                    {row.title}
                  </Link>
                  <p className="mt-0.5 flex flex-wrap gap-x-4 text-sm text-muted-foreground">
                    <span>
                      {row.space.name}, {created ? t('created') : t('versions', { count: row.versions })}
                    </span>
                    {row.added + row.removed > 0 ? <span>{tr('linesChanged', { added: row.added, removed: row.removed })}</span> : null}
                    {created && row.version === 1 ? null : (
                      <Link
                        href={spacePageChangesHref(row.space.key, row.id, { from: row.firstVersion - 1, to: row.version })}
                        className="tlink inline-flex items-center text-foreground max-sm:min-h-11"
                        aria-label={t('compareOf', { title: row.title })}
                      >
                        {t('compare')}
                      </Link>
                    )}
                  </p>
                </div>
                {latest ? (
                  <Who type={latest.type} id={latest.id} name={latest.label} className="shrink-0">
                    {others.length > 0 ? <span>{t('andOthers', { count: others.length })} </span> : null}
                    <When at={row.at} />
                  </Who>
                ) : null}
              </li>
            );
          })}
        </ul>
        <div className="mt-4 flex flex-wrap gap-3">
          {page > 1 ? (
            <Link href={href({ page: page > 2 ? String(page - 1) : '' })} className={buttonVariants({ variant: 'outline' })}>
              {t('newer')}
            </Link>
          ) : null}
          {found.length > ROWS ? (
            <Link href={href({ page: String(page + 1) })} className={buttonVariants({ variant: 'outline' })}>
              {tr('older')}
            </Link>
          ) : null}
        </div>
      </div>

      <ChangedSkills workspaceId={session.workspace.id} skills={skills} note={t('skillsNote')} withSpace />
    </div>
  );
}
