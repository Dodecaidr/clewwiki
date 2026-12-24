/** Classes of the menus drawn over the page, so that they all look the same. */
export const menuPanel =
  // Hung on its button it may stick out of a narrow screen: `DetailsMenu` moves it back in.
  'absolute z-40 mt-2 grid grid-cols-[minmax(0,1fr)] max-h-[min(36rem,75dvh)] w-64 max-w-[calc(100vw-2rem)] overflow-y-auto border-2 border-foreground bg-background text-base text-foreground';
export const menuItem =
  'flex min-h-11 w-full cursor-pointer items-center gap-2 px-4 py-1.5 text-left hover:bg-secondary focus-visible:-outline-offset-2';
/** A list that opens where something is typed; it brings its own place and size. */
export const typingPanel = 'border-2 border-foreground bg-background text-base text-foreground';
/** The one that deletes. */
export const menuDanger = 'text-destructive';
export const menuHeading = 'px-4 pb-1 pt-3 text-sm font-semibold text-muted-foreground';
export const menuDivider = 'border-t border-border';
