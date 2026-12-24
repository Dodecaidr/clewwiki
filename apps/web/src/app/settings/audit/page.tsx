import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTimeZone, getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { PageHead } from '@/components/page-head';
import { Button, buttonVariants } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';
import { Mark } from '@/components/who';
import { listAuditEntries } from '@/lib/audit';
import type { AuditActorType, ListAuditOptions } from '@/lib/audit';
import { auditGroupNames } from '@/lib/audit-groups';
import type { AuditGroup } from '@/lib/audit-groups';
import { describeAudit } from '@/lib/audit-view';
import type { AuditLine } from '@/lib/audit-view';
import { startOfDay } from '@/lib/days';
import { loginHref } from '@/lib/login-href';
import { dayKey } from '@/lib/reviews/timeline';
import { resolveActors } from '@/lib/reviews/service';
import { getSessionContext } from '@/lib/session';
import { spacePageHref } from '@/lib/spaces/urls';

export const dynamic = 'force-dynamic';

const ROWS = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PERSON = /^(user|agent):(.{1,200})$/;

type Query = { group?: string; who?: string; from?: string; to?: string; before?: string };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('audit');
  return { title: t('title') };
}

/** Who did what in the organization, for its administrators. */
export default async function AuditPage({ searchParams }: { searchParams: Promise<Query> }) {
  const session = await getSessionContext();
  if (!session) redirect(await loginHref());
  if (session.role !== 'admin') notFound();

  const query = await searchParams;
  const t = await getTranslations('audit');
  const format = await getFormatter();
  const timeZone = await getTimeZone();

  const group: AuditGroup | 'main' | 'all' =
    query.group === 'all' ? 'all' : (auditGroupNames.find((name) => name === query.group) ?? 'main');
  const person = PERSON.exec(query.who ?? '');
  const actor = person ? { type: person[1] as AuditActorType, id: person[2]! } : null;
  const who = actor ? `${actor.type}:${actor.id}` : query.who === 'user' || query.who === 'agent' ? query.who : '';
  const from = startOfDay(query.from, timeZone);
  const to = startOfDay(query.to, timeZone, 1);

  const filters: ListAuditOptions = {
    group: group === 'all' ? undefined : group,
    actor: actor ?? undefined,
    actorType: who === 'user' || who === 'agent' ? who : undefined,
    since: from ?? undefined,
    until: to ?? undefined,
  };
  const rows = await listAuditEntries(session.workspace.id, {
    ...filters,
    before: query.before && UUID.test(query.before) ? query.before : undefined,
    limit: ROWS + 1,
  });
  const [lines, nameOf] = await Promise.all([
    describeAudit(session.workspace.id, rows.slice(0, ROWS)),
    resolveActors(session.workspace.id, actor ? [actor] : []),
  ]);

  const days = new Map<string, AuditLine[]>();
  for (const line of lines) {
    const day = dayKey(line.row.createdAt, timeZone);
    days.set(day, [...(days.get(day) ?? []), line]);
  }

  const href = (change: Partial<Query>): string => {
    const next = new URLSearchParams();
    const all: Query = { group: group === 'main' ? '' : group, who, from: from ? query.from : '', to: to ? query.to : '', ...change };
    for (const [key, value] of Object.entries(all)) if (value) next.set(key, value);
    const search = next.toString();
    return search === '' ? '/settings/audit' : `/settings/audit?${search}`;
  };
  const csv = new URLSearchParams({ format: 'csv' });
  if (group !== 'all') csv.set('group', group);
  if (actor) csv.set('actor_id', actor.id);
  if (actor || filters.actorType) csv.set('actor_type', actor?.type ?? filters.actorType!);
  if (from) csv.set('since', from.toISOString());
  if (to) csv.set('until', to.toISOString());

  const label = (action: string, metadata?: Record<string, unknown> | null): string => {
    const plain = `actions.${action.replace('.', '_')}`;
    // Switching a rule on and off are two different pieces of news, and so are
    // renaming a space and letting people into it.
    const fields = Array.isArray(metadata?.fields) ? metadata.fields : [];
    const told =
      typeof metadata?.required === 'boolean'
        ? `${plain}_${metadata.required ? 'on' : 'off'}`
        : fields.some((field) => field === 'restricted' || field === 'default_role')
          ? `${plain}_access`
          : plain;
    const key = t.has(told) ? told : plain;
    return t.has(key) ? t(key) : action;
  };
  const last = rows.length > ROWS ? lines.at(-1)?.row.id : undefined;
  const filtered = group !== 'main' || who !== '' || from !== null || to !== null;

  return (
    <div>
      <PageHead
        title={t('title')}
        actions={
          <a href={`/api/v1/audit?${csv.toString()}`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            {t('export')}
          </a>
        }
      />
      <form method="get" className="mb-10 flex flex-wrap items-end gap-4">
        <Field label={t('groupLabel')} htmlFor="audit-group">
          <Select id="audit-group" name="group" defaultValue={group} className="sm:w-64">
            {(['main', 'all', ...auditGroupNames] as const).map((name) => (
              <option key={name} value={name}>
                {t(`group_${name}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('whoLabel')} htmlFor="audit-who">
          <Select id="audit-who" name="who" defaultValue={who} className="sm:w-52">
            <option value="">{t('whoAll')}</option>
            <option value="user">{t('whoPeople')}</option>
            <option value="agent">{t('whoAgents')}</option>
            {actor ? <option value={who}>{nameOf(actor).label}</option> : null}
          </Select>
        </Field>
        <Field label={t('fromLabel')} htmlFor="audit-from">
          <Input id="audit-from" type="date" name="from" defaultValue={from ? query.from : ''} />
        </Field>
        <Field label={t('toLabel')} htmlFor="audit-to">
          <Input id="audit-to" type="date" name="to" defaultValue={to ? query.to : ''} />
        </Field>
        <Button type="submit" variant="outline">
          {t('show')}
        </Button>
        {filtered ? (
          <Link href="/settings/audit" className="tlink py-2.5 text-sm">
            {t('reset')}
          </Link>
        ) : null}
      </form>

      {lines.length === 0 ? <p className="text-muted-foreground">{t('empty')}</p> : null}
      {[...days].map(([day, entries]) => (
        <section key={day} aria-labelledby={`day-${day}`} className="mb-10">
          <h2 id={`day-${day}`} className="sec-title border-t-2 border-foreground pt-4 pb-2">
            {format.dateTime(entries[0]!.row.createdAt, { dateStyle: 'long' })}
          </h2>
          <ul>
            {entries.map(({ row, actorName, subject, page }) => (
              <li key={row.id} className="grid gap-x-5 gap-y-1 border-b border-border py-3 sm:grid-cols-[4rem_13rem_minmax(0,1fr)]">
                <time dateTime={row.createdAt.toISOString()} className="text-sm text-muted-foreground">
                  {format.dateTime(row.createdAt, { hour: '2-digit', minute: '2-digit' })}
                </time>
                <Link
                  href={href({ who: `${row.actorType}:${row.actorId}` })}
                  title={t('onlyThis', { name: actorName })}
                  className="flex min-w-0 items-center gap-2 self-start text-sm hover:underline"
                >
                  <Mark type={row.actorType} name={actorName} />
                  <span className="truncate">{actorName}</span>
                </Link>
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <p>
                    <span className={/(rejected|failed|rate_limited|purged)$/.test(row.action) ? 'text-destructive' : undefined}>
                      {label(row.action, row.metadata as Record<string, unknown> | null)}
                    </span>
                    {subject === null ? null : page ? (
                      <>
                        {': '}
                        <Link href={spacePageHref(page.spaceKey, page.id)} className="tlink">
                          {subject}
                        </Link>
                      </>
                    ) : (
                      `: ${subject}`
                    )}
                  </p>
                  <details className="mt-1 text-sm text-muted-foreground">
                    <summary className="w-fit cursor-pointer py-1 max-sm:py-3">{t('details')}</summary>
                    <dl className="grid gap-x-4 gap-y-1 py-2 font-mono text-xs sm:grid-cols-[12rem_minmax(0,1fr)]">
                      {[
                        ['action', row.action],
                        ['target', row.target],
                        ...Object.entries(row.metadata ?? {}),
                      ]
                        .filter(([, value]) => value !== null && value !== undefined)
                        .map(([key, value]) => (
                          <div key={String(key)} className="contents">
                            <dt>{String(key)}</dt>
                            <dd className="text-foreground max-sm:mb-1.5">{typeof value === 'string' ? value : JSON.stringify(value)}</dd>
                          </div>
                        ))}
                    </dl>
                  </details>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {last ? (
        <Link href={href({ before: last })} className={buttonVariants({ variant: 'outline' })}>
          {t('older')}
        </Link>
      ) : null}
    </div>
  );
}
