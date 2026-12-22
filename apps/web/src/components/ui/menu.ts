/** Classes of the menus drawn over the page, so that they all look the same. */
export const menuPanel =
  'absolute z-40 mt-1 grid grid-cols-[minmax(0,1fr)] max-h-[min(32rem,75dvh)] w-60 max-w-[calc(100vw-2rem)] gap-0.5 overflow-y-auto rounded-(--radius-base) border border-border bg-card p-1 text-sm shadow-sm';
export const menuItem =
  'flex min-h-8 w-full items-center gap-2 rounded-(--radius-base) px-2 py-1 text-left hover:bg-secondary max-lg:min-h-11';
export const menuHeading = 'px-2 pb-0.5 pt-2 text-xs font-medium text-muted-foreground';
export const menuDivider = 'my-1 border-t border-border';
