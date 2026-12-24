import { cloneElement, isValidElement } from 'react';
import type { ComponentProps, ReactElement, ReactNode } from 'react';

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
      className={cn('field min-h-11 w-full pl-3 pr-9 text-base', className)}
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
  /** What is wrong with what was entered. */
  error?: ReactNode;
  children: ReactNode;
}

interface Described {
  id?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
}

export function Field({ label, htmlFor, hint, error, children }: FieldProps) {
  const errorId = `${htmlFor}-error`;
  const hintId = `${htmlFor}-hint`;
  // The line under a field is read out with it, whoever wrote the field.
  const entry = isValidElement(children) ? (children as ReactElement<Described>) : null;
  const field =
    entry && entry.props.id === htmlFor && (hint || error)
      ? cloneElement(entry, {
          'aria-describedby': [entry.props['aria-describedby'], error ? errorId : null, hint ? hintId : null].filter(Boolean).join(' '),
          ...(error ? { 'aria-invalid': true } : {}),
        })
      : children;
  return (
    <div className="grid max-w-[35rem] content-start gap-2">
      <Label htmlFor={htmlFor}>{label}</Label>
      {field}
      {error ? (
        <p id={errorId} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {hint ? (
        <p id={hintId} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
