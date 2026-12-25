'use client';

import { useTranslations } from 'next-intl';
import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { useKeyboardInset, useNarrow } from './use-narrow';
import { Icon } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * Short lines about what has just happened, with the way back where there is
 * one. They stand under the bars, at the right; on a phone, over the tools.
 */

export interface Notice {
  /** A later line about the same thing takes the place of the earlier one. */
  id: string;
  text: string;
  /** Something went wrong. */
  bad?: boolean;
  /** Stays until it is answered or taken back. */
  stays?: boolean;
  actions?: Array<{ label: string; run: () => void }>;
}

export interface Notices {
  show: (notice: Notice) => void;
  drop: (id: string) => void;
}

const SHOWN_MS = 10_000;

const ListContext = createContext<Notice[]>([]);
const NoticesContext = createContext<Notices>({ show: () => undefined, drop: () => undefined });
export const useNotices = (): Notices => useContext(NoticesContext);

export function NoticesProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Notice[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const drop = useCallback((id: string) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setList((before) => (before.some((entry) => entry.id === id) ? before.filter((entry) => entry.id !== id) : before));
  }, []);
  const show = useCallback(
    (notice: Notice) => {
      clearTimeout(timers.current.get(notice.id));
      if (!notice.stays) timers.current.set(notice.id, setTimeout(() => drop(notice.id), SHOWN_MS));
      setList((before) => [...before.filter((entry) => entry.id !== notice.id), notice].slice(-3));
    },
    [drop],
  );
  const notices = useMemo(() => ({ show, drop }), [show, drop]);

  return (
    <NoticesContext.Provider value={notices}>
      <ListContext.Provider value={list}>{children}</ListContext.Provider>
    </NoticesContext.Provider>
  );
}

/** Where the lines are drawn: inside the bars that stay on the screen. */
export function NoticeList() {
  const t = useTranslations('editor');
  const list = useContext(ListContext);
  const { drop } = useNotices();
  const narrow = useNarrow();
  const inset = useKeyboardInset();
  return (
    <div
      className="pointer-events-none absolute top-full right-10 z-30 mt-2 grid max-w-xl justify-items-end gap-2 max-sm:fixed max-sm:inset-x-0 max-sm:top-auto max-sm:mt-0 max-sm:max-w-none max-sm:justify-items-stretch max-sm:gap-0"
      style={narrow ? { bottom: `calc(${inset}px + 3.25rem)` } : undefined}
    >
      {list.map((notice) => (
        <div
          key={notice.id}
          role={notice.bad ? 'alert' : 'status'}
          className={cn(
            'pointer-events-auto flex items-center gap-1 border-2 bg-background py-1 pl-4 text-base max-sm:border-x-0 max-sm:border-b-0',
            notice.bad ? 'border-destructive' : 'border-foreground',
          )}
        >
          <span className="min-w-0 py-1.5 pr-3 leading-snug [overflow-wrap:anywhere]">{notice.text}</span>
          <span className="ml-auto flex shrink-0 items-center">
            {notice.actions?.map((action) => (
              <Button
                key={action.label}
                size="sm"
                variant="ghost"
                className="px-3 underline underline-offset-4"
                onClick={() => {
                  drop(notice.id);
                  action.run();
                }}
              >
                {action.label}
              </Button>
            ))}
            <Button size="sm" variant="ghost" className="w-10 px-0" aria-label={t('noticeClose')} onClick={() => drop(notice.id)}>
              <Icon name="close" />
            </Button>
          </span>
        </div>
      ))}
    </div>
  );
}
