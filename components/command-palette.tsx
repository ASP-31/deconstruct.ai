'use client';

import {
  CommandDialog,
  CommandEmpty,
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
      <CommandInput placeholder="Search" />
      <CommandList>
        <CommandEmpty>No results.</CommandEmpty>
        {files.map((f) => (
          <CommandItem key={f.path} value={f.path} onSelect={() => { onSelectFile(f); close(); }}>
            {f.path}
          </CommandItem>
        ))}
        {slides.map((s, i) => (
          <CommandItem
            key={`${s.targetFile}-${i}`}
            value={`${s.title} ${s.targetFile}`}
            onSelect={() => { onSelectSlide(s, i); close(); }}
          >
            {s.title}
          </CommandItem>
        ))}
        <CommandItem value="overview" onSelect={() => { onJump('overview'); close(); }}>
          Overview
        </CommandItem>
        <CommandItem value="questions" onSelect={() => { onJump('questions'); close(); }}>
          Questions
        </CommandItem>
        <CommandItem value="home" onSelect={() => { window.location.href = '/'; }}>
          Home
        </CommandItem>
      </CommandList>
    </CommandDialog>
  );
}
