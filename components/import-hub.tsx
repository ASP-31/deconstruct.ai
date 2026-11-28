'use client';

import { UploadZone } from '@/components/upload-zone';
import { GitHubImportCard } from '@/components/github-import-card';
import { cn } from '@/lib/utils';

interface ImportHubProps {
  compact?: boolean;
  className?: string;
}

export function ImportHub({ compact = false, className }: ImportHubProps) {
  return (
    <div
      className={cn(
        'grid w-full grid-cols-1 items-stretch gap-5 md:grid-cols-2',
        className
      )}
    >
      <UploadZone compact={compact} />
      <GitHubImportCard compact={compact} />
    </div>
  );
}
