import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

/** What the editor's menus put before a name. Drawn on the same grid as the rest of the icons, a step thinner. */
const PATHS = {
  table: <path d="M2 3.5h16v13H2zM2 8h16M9 8v8.5" />,
  image: <path d="M2 3.5h16v13H2zM2 14l5-5 4 4 3-3 4 4" />,
  file: <path d="M4 2.5h8l4 4v11H4zM12 2.5v4h4" />,
  page: <path d="M4 2.5h12v7M4 2.5v15h6M11 16l6-6M12.5 10H17v4.5" />,
  person: (
    <>
      <circle cx="10" cy="6.5" r="3.5" />
      <path d="M3 17.5c0-4 3-5.5 7-5.5s7 1.5 7 5.5" />
    </>
  ),
  code: <path d="M7 5l-5 5 5 5M13 5l5 5-5 5" />,
  bullet: (
    <>
      <path d="M8 5h10M8 10h10M8 15h10" />
      <path d="M2 4h2v2H2zM2 9h2v2H2zM2 14h2v2H2z" fill="currentColor" stroke="none" />
    </>
  ),
  ordered: <path d="M10 5.5h8M10 14.5h8M2.5 3.5 4.5 2v7M2 12.5c0-2 4.5-2 4.5.3 0 1.7-3.5 2.7-4.5 5.2h5" />,
  task: <path d="M2 2h7v7H2zM3.8 5.2l1.4 1.5 2-2.8M2 12h7v6H2zM12 5.5h6M12 15h6" />,
  quote: <path d="M3 3v14M8 7h10M8 13h7" />,
  rule: <path d="M2 10h16M6 4h8M6 16h8" />,
  note: <path d="M3 3h14v14H3zM10 9v5M10 5.5V7" />,
  tip: <path d="M3 3h14v14H3zM6 10l3 3 5-6" />,
  warning: <path d="m10 3 8 14H2z" className="fill-destructive" stroke="none" />,
  caution: <path d="M6.5 2.5h7l4 4v7l-4 4h-7l-4-4v-7zM7 7l6 6M13 7l-6 6" />,
  mermaid: <path d="M2 3h7v5H2zM11 12h7v5h-7zM5.5 8v6.5H11" />,
  chart: <path d="M3 17V9h3v8M8.5 17V3h3v14M14 17v-6h3v6M1 17h18" />,
  up: <path d="M10 17V4M5 9l5-5 5 5" />,
  down: <path d="M10 3v13M5 11l5 5 5-5" />,
  left: <path d="M17 10H4M9 5l-5 5 5 5" />,
  right: <path d="M3 10h13M11 5l5 5-5 5" />,
  copy: <path d="M3 3h10v10H3zM7 13v4h10V7h-4" />,
  delete: <path d="M3 5h14M7 5V2.5h6V5M5 5l1 12.5h8L15 5" />,
  columnLeft: <path d="M12 3h5v14h-5zM5 7v6M2 10h6" />,
  columnRight: <path d="M3 3h5v14H3zM15 7v6M12 10h6" />,
  rowDown: <path d="M3 3h14v5H3zM10 11v7M6.5 14.5h7" />,
  rowUp: <path d="M3 12h14v5H3zM10 2v7M6.5 5.5h7" />,
  paragraph: <path d="M3 5h14M3 10h14M3 15h9" />,
  find: (
    <>
      <circle cx="9" cy="9" r="5.5" />
      <path d="m13 13 4.500 4.500" />
    </>
  ),
  redo: <path d="M12 4.500 15.500 8 12 11.500M15.500 8h-7a4 4 0 0 0 0 8H12" />,
  strike: <path d="M2 10h16M14 5.500C13.500 4 12 3 10 3 7.500 3 6 4.300 6 6.200c0 .9.4 1.700 1.100 2.300M6 14.500c.5 1.500 2 2.500 4 2.500 2.500 0 4-1.300 4-3.200 0-.6-.1-1.100-.4-1.500" />,
  markdown: <path d="M2 4h16v12H2zM5 13V7.500l2 2.500 2-2.500V13M13.500 7.500V13M11.500 11l2 2 2-2" />,
  keys: <path d="M1.500 5h17v10.500h-17zM4.500 8h1.500M8 8h1.500M11.500 8H13M15 8h1M6 12.500h8" />,
  pencil: <path d="m3 17 1-4L14 3l3 3L7 16zM12 5l3 3" />,
  link: <path d="m8 12 4-4M9 5l2-2a3.5 3.5 0 0 1 5 5l-2 2M11 15l-2 2a3.5 3.5 0 0 1-5-5l2-2" />,
  grip: (
    <g fill="currentColor" stroke="none">
      {[5, 10, 15].flatMap((y) => [7, 13].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.3" />))}
    </g>
  ),
} satisfies Record<string, ReactNode>;

export type EditorIconName = keyof typeof PATHS | 'h2' | 'h3';

export function EditorIcon({ name, className }: { name: EditorIconName; className?: string }) {
  if (name === 'h2' || name === 'h3') {
    return (
      <span aria-hidden className={cn('w-5 shrink-0 text-center text-sm font-bold', className)}>
        {name.toUpperCase()}
      </span>
    );
  }
  return (
    <svg aria-hidden viewBox="0 0 20 20" className={cn('size-5 shrink-0', className)} fill="none" stroke="currentColor" strokeWidth="1.5">
      {PATHS[name]}
    </svg>
  );
}
