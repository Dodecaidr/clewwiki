import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';

import { PageHead } from '@/components/page-head';
import { Section } from '@/components/ui/section';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('about');
  return { title: t('title') };
}

/**
 * The About screen is one of the three attribution placements required by the
 * AGPL-3.0 Section 7 additional terms that ship with this project (the others
 * being the README and the application footer). The attribution line below must
 * stay present and unmodified.
 */
export default async function AboutPage() {
  const t = await getTranslations('about');

  return (
    <div className="grid gap-8">
      <PageHead title={t('title')} lead={t('what')} />

      <Section title={t('authorHeading')}>
        <div className="text-sm">
          <p>
            clewwiki — created by Dodecaidr (
            <a
              className="tlink"
              href="https://dodecaidr.pro"
              rel="noreferrer"
            >
              https://dodecaidr.pro
            </a>
            )
          </p>
        </div>
      </Section>

      <Section title={t('licenseHeading')}>
        <div className="text-sm text-muted-foreground">
          <p>{t('license')}</p>
        </div>
      </Section>
    </div>
  );
}
