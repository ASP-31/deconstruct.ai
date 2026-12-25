import * as React from 'react';
import { cn } from '@/lib/utils';

export type FieldInputProps = React.InputHTMLAttributes<HTMLInputElement>;

/** Underlined editorial text input. */
export const FieldInput = React.forwardRef<HTMLInputElement, FieldInputProps>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        'h-12 w-full border-b border-subtle bg-transparent text-lg text-ink outline-none transition-colors placeholder:text-subtle focus:border-accent disabled:opacity-50',
        className
      )}
      {...props}
    />
  )
);
FieldInput.displayName = 'FieldInput';

export type FieldLabelProps = React.LabelHTMLAttributes<HTMLLabelElement>;

/** Label paired with FieldInput. */
export const FieldLabel = React.forwardRef<HTMLLabelElement, FieldLabelProps>(
  ({ className, ...props }, ref) => (
    <label ref={ref} className={cn('text-base text-muted', className)} {...props} />
  )
);
FieldLabel.displayName = 'FieldLabel';
