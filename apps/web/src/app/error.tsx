'use client';

import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';

import { PageHead } from '@/components/page-head';
import { Button, buttonVariants } from '@/components/ui/button';

/**
 * Route-level error boundary. It deliberately shows no message from the thrown
 * error: an error raised while talking to the database can carry a connection
 * string, and this page is reachable by an unauthenticated visitor.
 */
export default function RouteError({ reset }: { error: Error; reset: () => void }) {
  const t = useTranslations('errors');
  const format = useFormatter();
  const [at] = useState(() => new Date());

  return (
    <div>
      <PageHead title={t('genericTitle')} />
      <div className="sec">
        <div className="col-span-full grid max-w-[39rem] gap-3">
          <h2 className="sec-title">{t('genericLead')}</h2>
          <p className="text-lg text-muted-foreground">
            {t('genericBody', { at: format.dateTime(at, { dateStyle: 'medium', timeStyle: 'medium' }) })}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button onClick={reset}>{t('retry')}</Button>
            <Link href="/" className={buttonVariants({ variant: 'outline' })}>
              {t('toHome')}
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
