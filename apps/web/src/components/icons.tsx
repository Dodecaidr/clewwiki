import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

/** Line icons drawn in the text's colour. Each stands next to a word or carries the word itself. */
const PATHS = {
  down: <path d="m5 8 5 5 5-5" />,
  right: <path d="m8 5 5 5-5 5" />,
  search: (
    <>
      <circle cx="9" cy="9" r="5.5" />
      <path d="m13 13 4 4" />
    </>
  ),
  menu: <path d="M3 5.5h14M3 10h14M3 14.5h14" />,
  close: <path d="m5 5 10 10M15 5 5 15" />,
  plus: <path d="M10 3.5v13M3.5 10h13" />,
  inbox: <path d="M3 11.5 5.5 4h9L17 11.5V16H3zM3 11.5h4l1 2h4l1-2h4" />,
  folder: <path d="M2.5 15.5v-11h5l2 2h8v9z" />,
  file: <path d="M5 2.5h6.5L15 6v11.5H5zM11.5 2.5V6H15" />,
  undo: <path d="M8 4.5 4.5 8 8 11.5M4.5 8h7a4 4 0 0 1 0 8H8" />,
  redo: <path d="M12 4.5 15.5 8 12 11.5M15.5 8h-7a4 4 0 0 0 0 8H12" />,
  check: <path d="m4 10.5 4 4 8-9" />,
  alert: (
    <>
      <circle cx="10" cy="10" r="7.5" />
      <path d="M10 6v5M10 13.2v.6" />
    </>
  ),
  more: (
    <g fill="currentColor" stroke="none">
      <circle cx="4.5" cy="10" r="1.5" />
      <circle cx="10" cy="10" r="1.5" />
      <circle cx="15.5" cy="10" r="1.5" />
    </g>
  ),
} satisfies Record<string, ReactNode>;

export function Icon({ name, label, className }: { name: keyof typeof PATHS; label?: string; className?: string }) {
  return (
    <svg
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? 'img' : undefined}
      viewBox="0 0 20 20"
      className={cn('size-4 shrink-0', className)}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
    >
      {PATHS[name]}
    </svg>
  );
}
