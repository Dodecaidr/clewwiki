import type { ReactNode } from 'react';

import { EditorIcon } from './editor-icons';
import type { EditorIconName } from './editor-icons';
import { cn } from '@/lib/utils';

export const rowClass = 'grid w-full cursor-pointer grid-cols-[1.75rem_minmax(0,1fr)_auto] items-center gap-x-2 px-4 py-1.5 text-left max-sm:min-h-12';

/** A line of an editor menu: a sign, a name with what it is for, and the keys that do the same. */
export function RowText({ icon, name, about, keys }: { icon: EditorIconName; name: ReactNode; about?: ReactNode; keys?: string }) {
  return (
    <>
      <EditorIcon name={icon} />
      <span className="min-w-0">
        <span className="block">{name}</span>
        {about ? <span className="block text-sm leading-snug opacity-75">{about}</span> : null}
      </span>
      {keys ? <span className="font-mono text-sm opacity-75 max-sm:hidden">{keys}</span> : null}
    </>
  );
}

export function MenuRow({
  icon,
  name,
  about,
  keys,
  danger,
  checked,
  disabled,
  onHover,
  onChoose,
}: {
  icon: EditorIconName;
  name: ReactNode;
  about?: ReactNode;
  keys?: string;
  danger?: boolean;
  /** Set for one of several kinds a thing can be. */
  checked?: boolean;
  /** Stays in the list, with the reason in `about`. */
  disabled?: boolean;
  onHover?: (over: boolean) => void;
  onChoose: () => void;
}) {
  return (
    <button
      type="button"
      role={checked === undefined ? 'menuitem' : 'menuitemradio'}
      aria-checked={checked}
      aria-disabled={disabled}
      onClick={disabled ? undefined : onChoose}
      onMouseEnter={(event) => {
        event.currentTarget.focus({ preventScroll: true });
      }}
      onFocus={() => onHover?.(true)}
      onBlur={() => onHover?.(false)}
      className={cn(
        rowClass,
        'min-h-10 outline-none focus:bg-secondary focus:shadow-[inset_3px_0_0_var(--color-foreground)]',
        danger && 'text-destructive',
        checked && 'font-semibold',
        disabled && 'cursor-default text-muted-foreground',
      )}
    >
      <RowText icon={icon} name={name} about={about} keys={keys} />
    </button>
  );
}

export function MenuGroup({ children }: { children: ReactNode }) {
  return <p className="px-4 pt-3 pb-1 text-sm font-semibold text-muted-foreground">{children}</p>;
}

export function MenuLine() {
  return <hr className="my-1.5 border-border" />;
}
