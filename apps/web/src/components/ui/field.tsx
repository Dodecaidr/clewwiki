import type { ComponentProps, ReactNode } from 'react';

import { cn } from '@/lib/utils';

export function Label({ className, ...props }: ComponentProps<'label'>) {
  return <label className={cn('text-sm font-semibold', className)} {...props} />;
}

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return (
    <input
      className={cn(
        'field min-h-11 w-full px-3 text-base',
        // A file field centres nothing by itself: its button and name sit at the top.
        'file:mr-3 file:h-full file:cursor-pointer file:border-0 file:bg-transparent file:font-medium',
        className,
      )}
      {...props}
    />
  );
}

export function Select({ className, ...props }: ComponentProps<'select'>) {
  return (
    <select
      className={cn(
        'field min-h-11 w-full px-3 text-base',
        className,
      )}
      {...props}
    />
  );
}

/** What every multi-line field looks like, whatever draws it. */
export const textareaClass = 'field w-full px-3 py-2.5 text-base leading-normal';

export interface FieldProps {
  label: string;
  htmlFor: string;
  hint?: ReactNode;
  children: ReactNode;
}

export function Field({ label, htmlFor, hint, children }: FieldProps) {
  return (
    <div className="grid max-w-[35rem] gap-2">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint ? <p className="text-sm text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
