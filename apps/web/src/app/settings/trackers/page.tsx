import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { Button } from '@/components/ui/button';
import { PageHead } from '@/components/page-head';
import { Section } from '@/components/ui/section';
import { loginHref } from '@/lib/login-href';
import { getSessionContext } from '@/lib/session';
import { readableTrackers } from '@/lib/trackers/service';
import { readTrackers } from '@/lib/trackers/settings';

import { removeTrackerAction } from './actions';
import { TrackerForm } from './tracker-form';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('trackers');
  return { title: t('title') };
}

/**
 * The organization's issue trackers. Everybody sees which trackers are linked;
 * only administrators add and remove them. Whether a token is configured is
 * shown as yes or no — the value never leaves the environment.
 */
export default async function TrackersPage() {
  const session = await getSessionContext();
  if (!session) redirect(await loginHref());
  const t = await getTranslations('trackers');
  const trackers = readTrackers(session.workspace);
  const readableNow = await readableTrackers(session.workspace);
  const isAdmin = session.role === 'admin';

  return (
    <div>
      <PageHead title={t('title')} lead={t('intro')} />

      <Section title={t('listHeading', { count: trackers.length })}>
        {trackers.length === 0 ? (
          <p className="text-muted-foreground">{t('none')}</p>
        ) : (
          <ul className="rows">
            {trackers.map((tracker) => (
              <li key={tracker.id} className="row">
                <div className="grid min-w-0 gap-1">
                  <span className="row-title">{tracker.name}</span>
                  <span className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
                    {tracker.kind === 'other' ? t('kindOther') : tracker.kind}, {tracker.base_url}
                  </span>
                  <span className="font-mono text-sm">{tracker.projects.join(', ')}</span>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2">
                  <span className="text-sm text-muted-foreground">
                    {readableNow.includes(tracker)
                      ? t('readable')
                      : tracker.token_env
                        ? t('tokenMissing', { name: tracker.token_env })
                        : t('linksOnly')}
                  </span>
                  {isAdmin ? (
                    <form action={removeTrackerAction}>
                      <input type="hidden" name="trackerId" value={tracker.id} />
                      <Button type="submit" variant="outline" size="sm" aria-label={`${t('remove')}: ${tracker.name}`}>
                        {t('remove')}
                      </Button>
                    </form>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {isAdmin ? (
        <Section title={t('addHeading')} note={<p>{t('addIntro')}</p>}>
          <TrackerForm />
        </Section>
      ) : null}
    </div>
  );
}
