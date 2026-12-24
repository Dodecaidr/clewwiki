import type { ComponentProps } from 'react';

import { Icon } from '@/components/icons';
import { cn } from '@/lib/utils';

/**
 * A part of a screen, laid out by the common grid: what `CardHeader` holds
 * stands on the left, what `CardBody` holds on the right. See `Section` for the
 * same in one component.
 */
export function Card({ className, ...props }: ComponentProps<'section'>) {
  return <section className={cn('sec', className)} {...props} />;
}

export function CardHeader({ className, ...props }: ComponentProps<'header'>) {
  return <header className={cn('grid min-w-0 content-start justify-items-start gap-2', className)} {...props} />;
}

/** `as="h1"` where the card is the whole screen, as it is when signing in. */
export function CardTitle({ as: Heading = 'h2', className, ...props }: ComponentProps<'h2'> & { as?: 'h1' | 'h2' }) {
  return <Heading className={cn(Heading === 'h1' ? 'h1m' : 'sec-title', className)} {...props} />;
}

export function CardDescription({ className, ...props }: ComponentProps<'p'>) {
  return <p className={cn('text-sm text-muted-foreground', className)} {...props} />;
}

export function CardBody({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('min-w-0 only:col-span-full', className)} {...props} />;
}

export type AlertTone = 'info' | 'success' | 'error';

const toneClasses: Record<AlertTone, string> = {
  info: 'bg-muted',
  success: 'bg-muted',
  error: 'border-2 border-destructive',
};

export function Alert({
  tone = 'info',
  className,
  children,
  ...props
}: ComponentProps<'div'> & { tone?: AlertTone }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn('flex items-start gap-3 px-4 py-3.5 text-base leading-normal', toneClasses[tone], className)}
      {...props}
    >
      {tone === 'info' ? null : (
        <Icon
          name={tone === 'error' ? 'alert' : 'check'}
          className={cn('mt-0.5 size-5', tone === 'error' && 'text-destructive')}
        />
      )}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
