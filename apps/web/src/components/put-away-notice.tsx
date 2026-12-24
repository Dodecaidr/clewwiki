'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import { Alert } from '@/components/ui/card';
import { Outcome } from '@/components/ui/outcome';

export type PutAwayNews = { what: 'restoredDone' | 'purgedDone'; title: string };
const EVENT = 'clewwiki:put-away';

/** Says that an entry has left the list: its own row, which would say so, goes with it. */
export function tellPutAway(news: PutAwayNews): void {
  window.dispatchEvent(new CustomEvent<PutAwayNews>(EVENT, { detail: news }));
}

export function PutAwayNotice() {
  const t = useTranslations('putAway');
  const [news, setNews] = useState<PutAwayNews | null>(null);
  useEffect(() => {
    const hear = (event: Event) => setNews((event as CustomEvent<PutAwayNews>).detail);
    window.addEventListener(EVENT, hear);
    return () => window.removeEventListener(EVENT, hear);
  }, []);
  return (
    <Outcome at={news} className="mb-6">
      {news ? <Alert tone="success">{t(news.what, { title: news.title })}</Alert> : null}
    </Outcome>
  );
}
