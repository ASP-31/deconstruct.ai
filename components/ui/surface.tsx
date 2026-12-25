import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const surfaceVariants = cva('transition-colors', {
  variants: {
    tone: {
      paper: 'bg-paper',
      raised: 'bg-raised',
      inset: 'bg-inset',
    },
    padding: {
      none: '',
      sm: 'p-5',
      md: 'p-8 sm:p-10',
      lg: 'p-10 sm:p-14',
    },
  },
  defaultVariants: {
    tone: 'raised',
    padding: 'md',
  },
});

export interface SurfaceProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof surfaceVariants> {}

/** Tokenized surface container for spreads, panels, and callouts. */
export const Surface = React.forwardRef<HTMLDivElement, SurfaceProps>(
  ({ className, tone, padding, ...props }, ref) => (
    <div ref={ref} className={cn(surfaceVariants({ tone, padding }), className)} {...props} />
  )
);
Surface.displayName = 'Surface';
