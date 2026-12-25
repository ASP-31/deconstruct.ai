'use client';

import * as React from 'react';
import { Command as CommandPrimitive } from 'cmdk';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { cn } from '@/lib/utils';

export function CommandDialog({
  open,
  onOpenChange,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-ink/25" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-[12vh] z-50 w-[min(92vw,42rem)] -translate-x-1/2 bg-paper shadow-menu outline-none"
        >
          <DialogPrimitive.Title className="sr-only">Search</DialogPrimitive.Title>
          <CommandPrimitive className="flex flex-col">
            {children}
            <div className="flex items-center justify-between border-t border-inset bg-raised px-8 py-3 text-caption text-muted">
              <span>Navigate with ↑ ↓</span>
              <span className="flex items-center gap-4">
                <span>↵ Open</span>
                <span>Esc Close</span>
              </span>
            </div>
          </CommandPrimitive>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export function CommandInput(props: React.ComponentPropsWithoutRef<typeof CommandPrimitive.Input>) {
  return (
    <CommandPrimitive.Input
      {...props}
      className={cn(
        'h-16 w-full bg-transparent px-8 text-lg font-medium text-ink outline-none placeholder:font-normal placeholder:text-subtle',
        props.className
      )}
    />
  );
}

export function CommandList(props: React.ComponentPropsWithoutRef<typeof CommandPrimitive.List>) {
  return (
    <CommandPrimitive.List
      {...props}
      className={cn('max-h-[62vh] overflow-y-auto pb-8', props.className)}
    />
  );
}

export function CommandEmpty(props: React.ComponentPropsWithoutRef<typeof CommandPrimitive.Empty>) {
  return <CommandPrimitive.Empty {...props} className="px-8 py-10 text-muted" />;
}

export function CommandGroup(props: React.ComponentPropsWithoutRef<typeof CommandPrimitive.Group>) {
  return (
    <CommandPrimitive.Group
      {...props}
      className={cn(
        '[&_[cmdk-group-heading]]:px-8 [&_[cmdk-group-heading]]:pb-2 [&_[cmdk-group-heading]]:pt-6 [&_[cmdk-group-heading]]:text-sm [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted',
        props.className
      )}
    />
  );
}

export function CommandItem(props: React.ComponentPropsWithoutRef<typeof CommandPrimitive.Item>) {
  return (
    <CommandPrimitive.Item
      {...props}
      className={cn(
        'flex cursor-pointer select-none items-center justify-between gap-6 px-8 py-2.5 text-lg text-ink outline-none data-[selected=true]:bg-inset',
        props.className
      )}
    />
  );
}
