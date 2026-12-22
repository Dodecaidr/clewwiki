'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

import { TIME_ZONE_COOKIE } from '@/lib/view/prefs';

/**
 * Tells the server which time zone the reader is in. The first page of a first
 * visit is drawn in the server's zone and redrawn once.
 */
export function TimeZoneSync() {
  const router = useRouter();
  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!zone) return;
    const entry = `${TIME_ZONE_COOKIE}=${zone}`;
    if (document.cookie.split('; ').includes(entry)) return;
    document.cookie = `${entry}; path=/; max-age=31536000; samesite=lax`;
    if (document.cookie.split('; ').includes(entry)) router.refresh();
  }, [router]);
  return null;
}
