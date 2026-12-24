import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { PageHead } from '@/components/page-head';
import { Section } from '@/components/ui/section';
import { When } from '@/components/when';
import { readableSize } from '@/lib/files/size';
import { loginHref } from '@/lib/login-href';
import { awaitsTwoStep, getSignedInUser } from '@/lib/session';
import { isNearlyFull, readServerStatus } from '@/lib/status';
import { cn } from '@/lib/utils';
import { isInstanceAdmin } from '@/lib/workspace';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('status');
  return { title: t('title') };
}

function Facts({ rows }: { rows: Array<[label: string, value: ReactNode]> }) {
  return (
    <dl className="rows">
      {rows.map(([label, value]) => (
        <div key={label} className="grid gap-x-6 py-2.5 sm:grid-cols-[16rem_minmax(0,1fr)]">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="[overflow-wrap:anywhere]">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** How the server is doing, for whoever runs it: nothing here belongs to one organization. */
export default async function StatusPage() {
  const user = await getSignedInUser();
  if (!user) redirect(await loginHref());
  if (await awaitsTwoStep()) redirect('/two-step');
  if (!(await isInstanceAdmin(user.id))) notFound();

  const t = await getTranslations('status');
  const tf = await getTranslations('files');
  const format = await getFormatter();
  const status = await readServerStatus();
  const size = (bytes: number) => (bytes === 0 ? t('nothing') : readableSize(bytes, format, tf));
  const used = (bytes: number, limit: number) => (
    <span className={cn(isNearlyFull(bytes, limit) && 'font-semibold text-destructive')}>
      {t('usedOf', { used: size(bytes), limit: size(limit) })}
      {isNearlyFull(bytes, limit) ? `, ${t('nearlyFull')}` : ''}
    </span>
  );

  return (
    <div>
      <PageHead title={t('title')} lead={t('intro')} />

      <Section title={t('failures')} note={<p>{t('failuresNote')}</p>}>
        {status.failures.length === 0 ? (
          <p className="text-lg">{t('noFailures')}</p>
        ) : (
          <ul className="rows">
            {status.failures.map((failure) => (
              <li key={`${failure.at.getTime()}-${failure.area}-${failure.text}`} className="row">
                <p className="font-mono text-sm [overflow-wrap:anywhere]" lang="en">
                  [{failure.area}] {failure.text}
                </p>
                <span className="shrink-0 text-sm text-muted-foreground">
                  {failure.count > 1 ? `${t('times', { count: failure.count })}, ` : ''}
                  <When at={failure.at} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={t('server')}>
        <Facts
          rows={[
            [t('version'), `clewwiki ${status.version}`],
            [t('started'), <When key="started" at={status.startedAt} />],
            [t('runtime'), `Node.js ${status.node}, PostgreSQL ${status.database.version}`],
            [t('mail'), status.mail ? t('on') : t('mailOff')],
            [t('sso'), status.sso ?? t('off')],
            [t('mcp'), status.mcp ? t('on') : t('off')],
          ]}
        />
      </Section>

      <Section title={t('room')} note={<p>{t('roomNote')}</p>}>
        <Facts
          rows={[
            [t('database'), size(status.database.bytes)],
            [
              t('filesKept'),
              status.files.driver === 'off' ? t('filesOff') : status.files.driver === 's3' ? t('filesS3') : t('filesLocal'),
            ],
            ...(status.files.free === null
              ? []
              : ([[t('free'), size(status.files.free)]] as Array<[string, ReactNode]>)),
            [t('fileUpload'), size(status.files.upload)],
            [t('imageUpload'), status.images.upload === 0 ? t('off') : size(status.images.upload)],
          ]}
        />
      </Section>

      <Section title={t('organizations')} note={<p>{t('organizationsNote')}</p>}>
        <ul className="rows">
          {status.organizations.map((org) => (
            <li key={org.id} className="py-3">
              <p className="row-title">{org.name}</p>
              <p className="mt-0.5 flex flex-wrap gap-x-5 text-sm text-muted-foreground">
                <span>{t('pages', { count: org.pages })}</span>
                <span>
                  {t('files')}: {used(org.files, status.files.limit)}
                </span>
                <span>
                  {t('images')}: {used(org.images, status.images.limit)}
                </span>
              </p>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
