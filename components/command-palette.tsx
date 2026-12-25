'use client';

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import type { ArchitectureSlide, ExtractedFile } from '@/types/analysis';

export type Destination = 'overview' | 'questions';

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  files: ExtractedFile[];
  slides: ArchitectureSlide[];
  onSelectFile: (file: ExtractedFile) => void;
  onSelectSlide: (slide: ArchitectureSlide, index: number) => void;
  onJump: (destination: Destination) => void;
}

export function CommandPalette({
  open,
  onOpenChange,
  files,
  slides,
  onSelectFile,
  onSelectSlide,
  onJump,
}: CommandPaletteProps) {
  const close = () => onOpenChange(false);
  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput placeholder="Search passages, files, or sections…" />
      <CommandList>
        <CommandEmpty>No results.</CommandEmpty>
        <CommandGroup heading="Passages">
          {slides.map((s, i) => (
            <CommandItem
              key={`${s.targetFile}-${i}`}
              value={`${s.title} ${s.targetFile}`}
              onSelect={() => { onSelectSlide(s, i); close(); }}
            >
              <span className="truncate">{s.title}</span>
              <span className="shrink-0 font-mono text-caption text-muted">
                {String(i + 1).padStart(2, '0')}
              </span>
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandGroup heading="Go to">
          <CommandItem value="overview" onSelect={() => { onJump('overview'); close(); }}>
            <span>Overview</span>
            <span className="shrink-0 text-caption text-muted">Section</span>
          </CommandItem>
          {slides.length > 0 && (
            <CommandItem value="questions" onSelect={() => { onJump('questions'); close(); }}>
              <span>Questions</span>
              <span className="shrink-0 text-caption text-muted">Section</span>
            </CommandItem>
          )}
          <CommandItem value="home" onSelect={() => { window.location.href = '/'; }}>
            <span>Home</span>
            <span className="shrink-0 text-caption text-muted">Route</span>
          </CommandItem>
        </CommandGroup>
        <CommandGroup heading="Files">
          {files.map((f) => (
            <CommandItem key={f.path} value={f.path} onSelect={() => { onSelectFile(f); close(); }}>
              <span className="truncate">{f.path}</span>
              <span className="shrink-0 text-caption text-muted">File</span>
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
