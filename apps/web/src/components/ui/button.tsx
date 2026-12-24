import { cva } from 'class-variance-authority';
import type { VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex cursor-pointer items-center justify-center gap-2 border text-center text-sm font-semibold disabled:pointer-events-none disabled:border-border disabled:bg-muted disabled:text-muted-foreground aria-disabled:pointer-events-none',
  {
    variants: {
      variant: {
        /** One on a screen or in a form. */
        primary: 'border-foreground bg-primary text-primary-foreground hover:bg-background hover:text-foreground',
        secondary: 'border-foreground bg-secondary text-secondary-foreground hover:bg-highlight',
        outline: 'border-foreground bg-background text-foreground hover:bg-secondary',
        destructive:
          'border-destructive bg-background text-destructive hover:bg-destructive hover:text-destructive-foreground',
        ghost: 'border-transparent bg-transparent hover:bg-secondary',
      },
      size: {
        sm: 'min-h-10 px-4 py-1.5 max-sm:min-h-11',
        md: 'min-h-11 px-4 py-2',
        lg: 'min-h-12 px-6 py-2 text-base',
      },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);

export type ButtonProps = ComponentProps<'button'> & VariantProps<typeof buttonVariants>;

export function Button({ className, variant, size, type = 'button', ...props }: ButtonProps) {
  return (
    <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />
  );
}

export { buttonVariants };
