import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { PageHead } from '@/components/page-head';
import { buttonVariants } from '@/components/ui/button';

export default async function NotFound() {
  const t = await getTranslations('errors');

  return (
    <div>
      <PageHead title={t('notFoundTitle')} />
      <div className="sec">
        <div className="col-span-full grid max-w-[39rem] gap-3">
          <h2 className="sec-title">{t('notFoundLead')}</h2>
          <p className="text-lg text-muted-foreground">{t('notFoundBody')}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Link href="/search" className={buttonVariants()}>
              {t('toSearch')}
            </Link>
            <Link href="/" className={buttonVariants({ variant: 'outline' })}>
              {t('toHome')}
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
